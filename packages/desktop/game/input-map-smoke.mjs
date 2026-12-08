import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const gameId = 'input-authored'
const hint = 'Mapped Interact reached the sensor'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })

/** Seed two saved Games with the same tiny Level so changing the selected Game
 * can prove settings, Play and export resolve the explicit owner. */
export async function seedSharedInputGame(page, fixture, chooseCommand, enter) {
  const seed = await fixture.save('input-blank')
  const levelId = 'shared-input-level'
  const player = { id: 'player', name: 'Player', transform: { x: 120, y: 90, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'motion', type: 'player2d', speed: 60 }, { id: 'body', type: 'boxCollider2d', width: 16, height: 16 }] }
  const sensor = { id: 'sensor', name: 'Input Sensor', transform: player.transform,
    components: [{ id: 'trigger', type: 'trigger2d', width: 100, height: 100, priority: 0 }] }
  const level = { id: levelId, name: 'Shared Input Level', width: 240, height: 180, entities: [player, sensor],
    spawns: [{ id: 'start', name: 'Start', x: 120, y: 90 }], exits: [],
    behaviors: [{ entityId: sensor.id, graphId: 'hint' }] }
  const workspace = {
    present: { version: 1, levels: [level], definitions: [],
      games: [{ id: 'input-legacy', name: 'Legacy controls', entryLevelId: levelId, levelIds: [levelId] },
        { id: gameId, name: 'Authored controls', entryLevelId: levelId, levelIds: [levelId] }],
      behaviorGraphs: [{ id: 'hint', name: 'Input observed', version: 1, entries: { interact: 'show' },
        nodes: [{ id: 'show', type: 'hint', text: hint }] }] },
    activeLevelId: levelId, past: [], future: [],
  }
  const path = join(fixture.root, 'input-shared.chorono.json')
  const workspace2D = seed.editorSession.workspace2D ?? { activeId: 'main', scenes: [{ id: 'main' }] }
  await writeFile(path, JSON.stringify({ ...seed,
    editorSession: { ...seed.editorSession, version: 3, workspace2D, gameWorkspace: workspace } }))
  await openInputProject(page, path, chooseCommand, enter)
}

/** Load a portable project through the editor's regular File menu and keep the
 * workspace at its normal wide layout. */
export async function openInputProject(page, path, chooseCommand, enter) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(path)
  await page.getByText(/Loaded scene from input-/).waitFor()
  const game = button(page.getByRole('navigation', { name: 'Editor mode' }), 'Game')
  if (await game.getAttribute('aria-pressed') !== 'true') await enter(game)
  await page.getByRole('combobox', { name: 'Game', exact: true }).waitFor()
}

/** Edit the production settings at both normal and 200% scale, checking that
 * deleting a conflicting control requires consent and Apply adds one Undo. */
export async function authorInputMap({ application, page, directory, chooseCommand, enter, compact, tabTo, capture, save }) {
  const picker = page.getByRole('combobox', { name: 'Game', exact: true })
  await picker.selectOption(gameId)
  const baseline = (await save('input-before-edit')).editorSession.gameWorkspace
  const editorWindow = await application.browserWindow(page)
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Input'))
  await enter(button(settings, 'Customize controls'))
  await compact(application, page)
  const initial = button(settings, 'Change Interact binding E')
  await tabTo(page, initial)
  await page.keyboard.press('Enter')
  await page.keyboard.press('a')
  await button(settings, 'Replace binding').waitFor()
  await capture(application, page, directory, '01-keyboard-conflict-200.png')
  await enter(button(settings, 'Keep current binding'))
  await tabTo(page, initial)
  await page.keyboard.press('Enter')
  await page.keyboard.press('f')
  await button(settings, 'Change Interact binding F').waitFor()
  const draftTrace = await verifyDraftTest({ application, page, settings, directory, enter, tabTo, capture })
  await editorWindow.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1440, 900) })
  await page.waitForFunction(() => innerWidth >= 1400)
  await capture(application, page, directory, '02-keyboard-input.png')

  await settings.getByRole('tab', { name: 'Gamepad', exact: true }).click()
  await settings.getByRole('combobox', { name: 'Interact gamepad binding', exact: true }).selectOption('1')
  await capture(application, page, directory, '03-gamepad-input.png')
  await settings.getByRole('tab', { name: 'Touch', exact: true }).click()
  await settings.getByRole('checkbox', { name: 'Show directional controls', exact: true }).uncheck()
  await capture(application, page, directory, '04-touch-input.png')
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  const applied = (await save('input-applied')).editorSession.gameWorkspace
  const mappings = applied.present.games.find(game => game.id === gameId)?.settings?.input
  assert.equal(applied.activeGameId, gameId)
  assert.equal(applied.present.games[0].settings?.input, undefined)
  assert.deepEqual(mappings?.keyboard.interact, ['KeyF'])
  assert.ok(mappings?.keyboard['move-left'].includes('KeyA'))
  assert.equal(mappings?.gamepad.buttons.interact, 1)
  assert.equal(mappings?.touch.stick, false)
  assert.equal(applied.past.length, 1)
  assert.deepEqual(applied.past[0], baseline.present, 'Isolated Test Input left the project source untouched.')
  await chooseCommand(page, 'Edit', 'Undo')
  const undone = (await save('input-undone')).editorSession.gameWorkspace
  assert.equal(undone.present.games.find(game => game.id === gameId)?.settings?.input, undefined)
  await chooseCommand(page, 'Edit', 'Redo')
  const redone = (await save('input-redone')).editorSession.gameWorkspace
  assert.deepEqual(redone, applied)
  return { gameId, mappings, applied, draftTrace }
}

/** The draft remap produces real trace rows before the shared Game command. */
async function verifyDraftTest({ application, page, settings, directory, enter, tabTo, capture }) {
  const test = button(settings, 'Test Input')
  await tabTo(page, test)
  await page.keyboard.press('Enter')
  const start = button(settings, 'Start Capture')
  await tabTo(page, start)
  await page.keyboard.press('Enter')
  const well = settings.getByRole('group', { name: 'Input capture area', exact: true })
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await well.elementHandle())
  const table = settings.getByRole('table', { name: 'Input trace', exact: true })
  await page.keyboard.press('e')
  await afterPresentation(page)
  assert.equal(await table.locator('[data-input-action="interact"]').count(), 0)
  await page.keyboard.press('f')
  const release = table.locator('[data-input-action="interact"][data-input-phase="release"]')
  const press = table.locator('[data-input-action="interact"][data-input-phase="press"]')
  await release.waitFor()
  assert.match(await press.textContent(), /KeyF/)
  assert.match(await release.textContent(), /KeyF/)
  const ticks = await Promise.all([press, release].map(async edge => ({
    tick: Number(await edge.getAttribute('data-input-tick')),
    sequence: Number(await edge.getAttribute('data-input-sequence')),
  })))
  assert.ok(ticks[0].tick >= 1 && ticks[0].tick <= ticks[1].tick && ticks[0].sequence < ticks[1].sequence)
  await release.evaluate(node => node.scrollIntoView({ block: 'nearest' }))
  await capture(application, page, directory, '07-test-input-draft-200.png')

  await attachStandardPad(page)
  await settings.getByText('Controller 1 · Standard mapping', { exact: true }).waitFor()
  await page.evaluate(() => window.choronoInputSmokeAxis(0.4))
  const raw = settings.getByText('0.4, 0', { exact: true }).first()
  const calibrated = settings.getByText('Calibrated move (x, y)', { exact: true }).locator('..').locator('dd')
  await raw.waitFor()
  await calibrated.filter({ hasText: /^0\.294, 0$/ }).waitFor()
  await page.evaluate(() => window.choronoInputSmokeAxis(0))
  await button(settings, 'Test Interact').click()
  await table.locator('[data-input-device="touch"][data-input-action="interact"][data-input-phase="press"]').waitFor()
  await well.focus()
  await page.keyboard.press('Escape')
  const pause = table.locator('[data-input-action="pause"][data-input-phase="press"]')
  await pause.filter({ hasText: /Transport/ }).waitFor()
  assert.equal(await settings.isVisible(), true)
  await enter(button(settings, 'Stop Capture'))
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await start.elementHandle())
  await enter(button(settings, 'Clear Trace'))
  assert.equal(await table.locator('[data-input-action="interact"]').count(), 0)
  await enter(button(settings, 'Test Input'))
  await detachStandardPad(page)
  return { ticks, gamepad: { raw: 0.4, effective: 0.294 }, touch: 'Interact', pauseContext: 'Transport' }
}

/** Let physical observations and the 60 Hz sampler finish using real frames. */
async function afterPresentation(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
}

/** Exercise the standard gamepad browser adapter with a controllable report. */
async function attachStandardPad(page) {
  await page.evaluate(() => {
    let x = 0
    let active = -1
    window.choronoInputSmokeAxis = value => { x = value }
    window.choronoInputSmokeButton = index => { active = index }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      mapping: 'standard', connected: true, index: 0, id: 'Input test pad',
      axes: [x, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: active === index, value: Number(active === index) })),
    }] })
  })
}

/** Return the browser to its real gamepad reports. */
async function detachStandardPad(page) {
  await page.evaluate(() => {
    delete navigator.getGamepads
    delete window.choronoInputSmokeAxis
    delete window.choronoInputSmokeButton
  })
}

/** Press an old key and let several actual animation frames finish before the
 * paired action proves the saved binding reaches the same behavior. */
async function verifyKeyboard(page, output) {
  await page.keyboard.press('e')
  await afterPresentation(page)
  assert.equal(await output.count(), 0)
  await page.keyboard.press('f')
  await output.waitFor()
}

/** The selected saved Game also owns the editor Play session on reopen. */
export async function verifyMappedEditor({ application, page, directory, enter, capture }) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const status = viewport.getByLabel('Game preview status')
  const output = viewport.getByRole('status').filter({ hasText: hint })
  assert.equal(await page.getByRole('combobox', { name: 'Game', exact: true }).inputValue(), gameId)
  await enter(button(viewport, 'Play Game'))
  await status.getByText('Target Input Sensor', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await button(viewport, 'Resume').waitFor()
  const tick = status.getByText(/^Tick \d+$/)
  const stoppedAt = await tick.textContent()
  await page.keyboard.press('f')
  assert.equal(await tick.textContent(), stoppedAt)
  assert.equal(await output.count(), 0)
  await page.keyboard.press('Escape')
  await button(viewport, 'Pause').waitFor()
  await verifyKeyboard(page, output)
  await capture(application, page, directory, '05-editor-interact.png')
  await enter(button(viewport, 'Stop'))
  for (let run = 1; run < 20; run++) {
    await enter(button(viewport, 'Play'))
    await status.getByText('Target Input Sensor', { exact: true }).waitFor()
    await enter(button(viewport, 'Stop'))
  }
  await status.getByText('Editing', { exact: true }).waitFor()
  return 20
}

/** Change the preview device independently from its 9:16 frame and verify
 * the real focused viewport uses only permitted source input. */
export async function verifyPreviewInput({ application, page, directory, enter, capture }) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const captureArea = viewport.getByRole('group', { name: 'Game input viewport', exact: true })
  const inputStatus = viewport.getByRole('status', { name: 'Preview input status', exact: true })
  const touch = viewport.getByRole('group', { name: 'Touch controls', exact: true })
  const setPreview = async (inputSource, resolution, screenshot) => {
    await enter(button(viewport, 'Preview device'))
    const settings = page.getByRole('dialog', { name: 'Game Preview Settings', exact: true })
    const size = settings.getByRole('combobox', { name: 'Preview resolution', exact: true })
    if (resolution) await size.selectOption(resolution)
    await settings.getByRole('combobox', { name: 'Preview input', exact: true }).selectOption(inputSource)
    assert.equal(await size.inputValue(), 'portrait')
    if (screenshot) await capture(application, page, directory, screenshot)
    await enter(button(settings, 'Done'))
    await settings.waitFor({ state: 'hidden' })
  }
  await setPreview('keyboard', 'portrait', '08-preview-input-settings.png')
  await enter(button(viewport, 'Play'))
  await inputStatus.filter({ hasText: /^Input · Keyboard · Capturing$/ }).waitFor()
  assert.equal(await touch.isVisible(), false)
  await viewport.getByLabel('Game preview status').getByText('1080 × 1920', { exact: true }).waitFor()
  const screen = await captureArea.locator('[data-panning]').boundingBox()
  assert.ok(screen && screen.height > 0 && Math.abs(screen.width / screen.height - 9 / 16) < 0.003)
  await viewport.locator('summary').filter({ hasText: /^Input trace$/ }).click()
  await captureArea.focus()
  const table = viewport.getByRole('table', { name: 'Input trace', exact: true })
  const output = viewport.getByRole('status').filter({ hasText: hint })
  await attachStandardPad(page)
  await afterPresentation(page)
  await page.evaluate(() => window.choronoInputSmokeButton(1))
  await afterPresentation(page)
  assert.equal(await output.count(), 0)
  assert.equal(await table.locator('[data-input-device="gamepad"]').count(), 0)
  await page.evaluate(() => window.choronoInputSmokeButton(-1))
  await verifyKeyboard(page, output)
  await table.locator('[data-input-phase="press"][data-input-action="interact"]').waitFor()
  await table.locator('[data-input-phase="release"][data-input-action="interact"]').waitFor()
  await capture(application, page, directory, '09-preview-keyboard-trace.png')

  await setPreview('auto')
  await captureArea.focus()
  await page.keyboard.press('a')
  await inputStatus.filter({ hasText: /^Input · Auto · Keyboard · Capturing$/ }).waitFor()
  await afterPresentation(page)
  await page.evaluate(() => window.choronoInputSmokeAxis(0.1))
  await afterPresentation(page)
  assert.match(await inputStatus.textContent(), /Auto · Keyboard/)
  await page.evaluate(() => window.choronoInputSmokeAxis(0.6))
  await inputStatus.filter({ hasText: /^Input · Auto · Gamepad · Capturing$/ }).waitFor()
  await page.evaluate(() => window.choronoInputSmokeAxis(0))
  await afterPresentation(page)
  await button(touch, 'Interact').click()
  await inputStatus.filter({ hasText: /^Input · Auto · Touch · Capturing$/ }).waitFor()
  await capture(application, page, directory, '10-preview-auto-trace.png')
  await enter(button(viewport, 'Stop'))
  await detachStandardPad(page)
  return { resolution: '9:16', fixed: 'Keyboard', auto: ['Keyboard', 'Gamepad', 'Touch'], ignoredStickNoise: 0.1 }
}

/** Observe keyboard, calibrated standard gamepad and touch in separate runs of
 * the same package. Real Chromium touch and desktop clicks exercise the touch HUD. */
export async function verifyMappedPlayer(page, directory, host) {
  const output = page.getByRole('status').filter({ hasText: hint })
  const start = async () => {
    await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
    await button(page, 'Start').click()
    await page.getByRole('status').filter({ hasText: 'Shared Input Level' }).waitFor()
  }
  await start()
  assert.equal(await button(page, 'Move left').isVisible(), false)
  await page.keyboard.press('Escape')
  await button(page, 'Resume').waitFor()
  await page.keyboard.press('f')
  assert.equal(await output.count(), 0)
  await page.keyboard.press('Escape')
  await button(page, 'Pause').waitFor()
  await verifyKeyboard(page, output)
  await page.screenshot({ path: join(directory, `06-${host}-keyboard.png`) })

  await page.reload()
  await start()
  await page.evaluate(() => {
    let active = -1
    window.choronoInputSmokeButton = index => { active = index }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      mapping: 'standard', connected: true, index: 0, id: 'Input smoke pad',
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: active === index, value: Number(active === index) })),
    }] })
  })
  const setButton = index => page.evaluate(index => new Promise(resolve => {
    window.choronoInputSmokeButton(index)
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }), index)
  await setButton(-1)
  await setButton(9)
  await button(page, 'Resume').waitFor()
  await setButton(-1)
  await setButton(9)
  await button(page, 'Pause').waitFor()
  await setButton(-1)
  await setButton(2)
  assert.equal(await output.count(), 0)
  await setButton(-1)
  await setButton(1)
  await output.waitFor()

  await page.reload()
  await start()
  const interact = button(page, 'Interact')
  if (host === 'web') await interact.tap()
  else await interact.click()
  await output.waitFor()
  return { keyboard: 'KeyF', gamepad: 'East (simulated standard report)', touch: host === 'web' ? 'Chromium tap' : 'pointer' }
}
