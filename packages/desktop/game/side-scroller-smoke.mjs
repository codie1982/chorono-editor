import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

/** Author the physics and shared controller in the packaged editor, then read
 * one complete Jump and landing from the actual Play state trace. */
export async function authorSideScroller({ application, page, fixture, directory, enter, chooseCommand,
  addComponent, selectComponent, editField, capture, compact, showPanel, saveProject, runGameSetup }) {
  const file = join(fixture, 'side-scroller-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/side-scroller-fixture.ts'],
    outfile: file, logOverride: { 'empty-import-meta': 'silent' } })
  const { makeSideScrollerEditorFixture } = createRequire(import.meta.url)(file)
  const { project, ids } = makeSideScrollerEditorFixture()
  const sourcePath = join(fixture, 'side-scroller-art.chorono.json')
  await writeFile(sourcePath, JSON.stringify(project))
  const native = await application.browserWindow(page)
  await native.evaluate(window => window.setContentSize(1440, 900))
  const release = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(release, () => release.press('Enter'))
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const transport = page.getByRole('group', { name: 'Game preview controls', exact: true })
  await enter(button(page, 'Open editor'))
  const importFile = async path => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
    await picker.setFiles(path)
    await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  }
  await importFile(sourcePath)
  await enter(button(modes, 'Game'))
  await runGameSetup(page, 'Locomotion authoring', { landscapeProfile: true, sideScroller: true,
    captureDefaults: () => capture(application, page, directory, '01-side-scroller-setup.png') })
  await button(explorer, 'Ground').waitFor()

  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Physics & Collision'))
  const preset = settings.getByRole('combobox', { name: 'Level physics preset', exact: true })
  assert.equal(await preset.inputValue(), 'side-scroller')
  await editField(settings, 'Gravity Y', 1000)
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await capture(application, page, directory, '02-side-scroller-physics.png')
  await enter(button(settings, 'Input'))
  await capture(application, page, directory, '03-side-scroller-input.png')
  await enter(button(settings, 'Cancel'))
  await enter(button(explorer, 'Level properties'))
  const gravity = inspector.getByRole('textbox', { name: 'Gravity Y', exact: true })
  const expectGravity = async expected => page.waitForFunction(({ node, expected }) => Number(node.value) === expected,
    { node: await gravity.elementHandle(), expected }, { timeout: 5000 })
  await expectGravity(1000)
  await chooseCommand(page, 'Edit', 'Undo')
  await expectGravity(980)
  await chooseCommand(page, 'Edit', 'Redo')
  await expectGravity(1000)

  await enter(button(explorer, 'Player'))
  await selectComponent(inspector, 'Player motion')
  await editField(inspector, 'Jump speed', 440)
  await capture(application, page, directory, '04-player-motion.png')
  await addComponent(page, inspector, '2D visual', async picker => {
    await picker.getByRole('combobox', { name: 'Visual source', exact: true }).selectOption(ids.compositionId)
  })
  await enter(button(inspector, 'Create Animation Controller…'))
  const create = page.getByRole('dialog', { name: 'Create Animation Controller', exact: true })
  assert.equal(await create.getByRole('checkbox', { name: 'Include Jump', exact: true }).isChecked(), true)
  await create.getByRole('combobox', { name: 'Idle clip', exact: true }).selectOption(ids.idleClip)
  await create.getByRole('combobox', { name: 'Run clip', exact: true }).selectOption(ids.runClip)
  await create.getByRole('combobox', { name: 'Jump clip', exact: true }).selectOption(ids.jumpClip)
  await create.getByRole('combobox', { name: 'Physics Speed parameter', exact: true }).selectOption(ids.speed)
  await capture(application, page, directory, '05-create-jump-controller.png')
  await enter(button(create, 'Create Controller'))

  const workbench = page.getByRole('dialog', { name: 'Animation Controller', exact: true })
  const tick = workbench.locator('[data-game-animation-tick]')
  const state = workbench.locator('[data-game-animation-state]')
  const contact = workbench.locator('[data-game-animation-grounded]')
  const previewGround = workbench.getByRole('checkbox', { name: 'Preview Grounded', exact: true })
  await compact(application, page)
  assert.equal(await previewGround.isChecked(), true)
  await previewGround.focus()
  await page.keyboard.press('Space')
  assert.equal(await previewGround.isChecked(), false)
  await enter(button(workbench, 'Step'))
  await state.filter({ hasText: 'Jump' }).waitFor()
  await contact.filter({ hasText: 'Airborne' }).waitFor()
  await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth === 1440 && innerHeight === 900)
  await enter(button(workbench, 'Close'))

  const savedPath = join(fixture, 'side-scroller-authored.chorono.json')
  const saved = await saveProject(application, page, savedPath)
  const level = saved.editorSession.gameWorkspace.present.levels[0]
  const player = level.entities.find(entity => entity.name === 'Player')
  const ground = level.entities.find(entity => entity.name === 'Ground')
  assert.equal(level.physics2d.gravityY, 1000)
  assert.equal(player.components.find(component => component.type === 'player2d').jumpSpeed, 440)
  const groundTop = ground.transform.y - ground.components.find(component => component.type === 'boxCollider2d').height / 2
  const halfPlayer = player.components.find(component => component.type === 'boxCollider2d').height / 2
  assert.equal(player.transform.y + halfPlayer, groundTop)
  const binding = player.components.find(component => component.type === 'animationController2d')
  const controller = saved.stateMachines.find(machine => machine.id === binding.stateMachineId)
  assert.deepEqual(controller.states.map(item => item.name), ['Idle', 'Run', 'Jump'])
  assert.equal(saved.parameters.find(parameter => parameter.id === binding.groundedParameterId).type, 'boolean')
  await importFile(savedPath)
  await enter(button(modes, 'Game'))
  await enter(button(explorer, 'Player'))
  await showPanel(page, 'Game Inspector', inspector)
  assert.equal(await inspector.getByRole('combobox', { name: 'Physics Grounded parameter', exact: true }).inputValue(), binding.groundedParameterId)

  await enter(button(transport, 'Play'))
  const runner = page.locator(`[data-game-viewport-view="preview"] [data-game-actor="${player.id}"]`)
  await runner.waitFor({ state: 'attached' })
  const jump = button(page, 'Jump')
  assert.equal(await jump.isEnabled(), true)
  await page.getByRole('group', { name: 'Game input viewport', exact: true }).focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(({ node, groundY }) => Number.parseFloat(node.style.top) < groundY - 12,
    { node: await runner.elementHandle(), groundY: player.transform.y })
  await enter(button(transport, 'Pause'))
  await enter(button(inspector, 'Open Animation Controller'))
  await contact.filter({ hasText: 'Airborne' }).waitFor()
  assert.equal(await state.textContent(), 'Jump')
  const pausedTick = Number(await tick.textContent())
  const graph = workbench.getByRole('region', { name: 'Animation state graph', exact: true })
  const guardLabels = await graph.getByRole('button', { name: /^Select .* transition$/ }).all()
  assert.equal(guardLabels.length, 5)
  const rectangles = await Promise.all(guardLabels.map(label => label.boundingBox()))
  for (let i = 0; i < rectangles.length; i++) {
    const first = rectangles[i]
    assert.ok(first)
    for (const second of rectangles.slice(i + 1)) {
      assert.ok(second && (first.x + first.width <= second.x || second.x + second.width <= first.x
        || first.y + first.height <= second.y || second.y + second.height <= first.y), 'Transition labels must remain separately selectable.')
    }
  }
  await enter(button(workbench, 'Step Play'))
  await page.waitForFunction(({ node, expected }) => Number(node.textContent) === expected,
    { node: await tick.elementHandle(), expected: pausedTick + 1 })
  await enter(button(graph, 'Select Jump state on graph'))
  await capture(application, page, directory, '06-live-jump-blend.png')
  await enter(button(workbench, 'Resume Play'))
  await contact.filter({ hasText: 'Grounded' }).waitFor()
  await enter(button(workbench, 'Pause Play'))
  await enter(button(workbench, 'State Trace'))
  const trace = workbench.getByRole('table', { name: 'Animation State Trace', exact: true })
  const launch = trace.getByRole('row', { name: /Idle → Jump.*Airborne/ })
  const land = trace.getByRole('row', { name: /Jump → Idle.*Grounded/ })
  const clip = trace.getByRole('row', { name: /jump-clip finished/ })
  await land.waitFor()
  assert.equal(await clip.count(), 1)
  const tickOf = async row => Number(await row.getByRole('cell').first().textContent())
  const launchTick = await tickOf(launch), landingTick = await tickOf(land)
  const clipFinishTick = await tickOf(clip)
  assert.equal(clipFinishTick - launchTick, 5)
  assert.ok(landingTick > clipFinishTick)
  await capture(application, page, directory, '07-landing-state-trace.png')
  await enter(button(workbench, 'Close'))
  await enter(button(transport, 'Stop'))
  return { levelId: level.id, levelName: level.name, physics: level.physics2d, binding,
    initialY: player.transform.y, keyboardZoom: 2, pausedTick, stepTick: pausedTick + 1, launchTick, landingTick, clipFinishTick,
    transitionLabelsVisibleSeparately: true }
}

/** Measure the orange Actor marker relative to the floor in the actual
 * rendered canvas. Relative distance remains valid while the camera moves. */
function measureJump({ canvas, initial, airborne }) {
  const { width, height } = canvas
  if (!width || !height) return false
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
  let floor = height, sum = 0, count = 0
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset + 3] !== 255) continue
    const y = Math.floor(offset / 4 / width)
    if (pixels[offset] === 81 && pixels[offset + 1] === 151 && pixels[offset + 2] === 149) floor = Math.min(floor, y)
    if (pixels[offset] === 237 && pixels[offset + 1] === 121 && pixels[offset + 2] === 23) { sum += y; count++ }
  }
  if (count < 16 || floor === height) return false
  const clearance = floor - sum / count
  if (initial !== undefined && (airborne ? clearance <= initial + 14 : Math.abs(clearance - initial) > 2)) return false
  return { clearance, floor, actorY: sum / count }
}

/** Check keyboard, touch control and a standard gamepad report through the
 * hosts' normal input APIs. The renderer and simulation remain unmodified. */
export async function verifySideScrollerPlayer(page, levelName, directory, platform) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: levelName }).waitFor()
  const viewport = page.getByLabel('Game viewport', { exact: true })
  await viewport.waitFor()
  const canvas = await viewport.elementHandle()
  const read = async (initial, airborne) => (await page.waitForFunction(measureJump, { canvas, initial, airborne })).jsonValue()
  const initial = await read()
  await viewport.focus()
  await page.keyboard.press('Space')
  const keyboard = await read(initial.clearance, true)
  await page.screenshot({ path: join(directory, `${platform}-keyboard-jump.png`) })
  await read(initial.clearance, false)
  const jump = page.getByRole('button', { name: 'Jump', exact: true })
  if (platform === 'web') await jump.tap()
  else await jump.click()
  const touch = await read(initial.clearance, true)
  await read(initial.clearance, false)

  // Install a neutral standard controller before its first south-button edge.
  await viewport.focus()
  await page.evaluate(() => {
    const south = { pressed: false, touched: false, value: 0 }
    const pad = { connected: true, mapping: 'standard', index: 0, axes: [0, 0, 0, 0],
      buttons: [south, ...Array.from({ length: 15 }, () => ({ pressed: false, touched: false, value: 0 }))] }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
    window.sideScrollerSmokeButton = south
  })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.evaluate(() => { window.sideScrollerSmokeButton.pressed = true })
  const gamepad = await read(initial.clearance, true)
  await page.evaluate(() => { window.sideScrollerSmokeButton.pressed = false })
  const landed = await read(initial.clearance, false)
  return { initial, keyboard, touch, gamepad, landed }
}
