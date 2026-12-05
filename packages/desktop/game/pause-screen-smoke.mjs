import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { openHudFile } from './hud-smoke.mjs'

const hudName = 'Course HUD'
const pauseName = 'Course pause'
const pauseLabel = 'Oyunu duraklat'
const resumeLabel = 'Oyuna dön'
const alternateLabel = 'Denemeyi sürdür'
const artName = 'Health card artwork'
const primaryColor = '#b5466e'
const playerColor = '#2bea9f'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const library = page => page.getByRole('region', { name: 'Content Library', exact: true })
const screenDialog = page => page.getByRole('dialog', { name: 'UI Screen', exact: true })
const gameSettings = page => page.getByRole('dialog', { name: 'Game Settings', exact: true })
const gameButton = (page, action, name) => page.locator(`[data-game-ui-action="${action}"]`).and(button(page, name))

/** Open an actual portable fixture and preserve the app's own 2D and Game
 * document commands. Screens and actions are authored only in the editor. */
async function openPauseFixture({ application, page, fixture, chooseCommand, enter, dismissToasts }) {
  const output = join(fixture, 'pause-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/pause-fixture.ts'],
    outfile: output, logOverride: { 'empty-import-meta': 'silent' } })
  const { portable, ids } = createRequire(import.meta.url)(output).makePauseEditorFixture()
  const path = join(fixture, 'pause-fixture.chorono.json')
  await writeFile(path, JSON.stringify(portable))
  const release = button(page, 'Close release notes')
  await page.addLocatorHandler(release, () => release.press('Enter'))
  await enter(button(page, 'Open editor'))
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1440, 900))
  await openHudFile(page, path, { chooseCommand, enter })
  await dismissToasts(page)
  return { ids, window }
}

/** Create an empty project screen from Content Library at its default folder. */
async function newScreen(page, name, role, enter) {
  const content = library(page)
  await enter(button(content.getByRole('navigation', { name: 'Content Library sources', exact: true }), 'UI'))
  await enter(button(content.getByRole('group', { name: 'Content Library actions', exact: true }), 'Add'))
  await enter(page.getByRole('menuitem', { name: 'UI Screen', exact: true }))
  const create = page.getByRole('dialog', { name: 'New UI Screen', exact: true })
  await field(create, 'Screen name').fill(name)
  await combo(create, 'Screen role').selectOption(role)
  await enter(button(create, 'Create Screen'))
  const dialog = screenDialog(page)
  await dialog.waitFor()
  assert.equal(await dialog.locator('[data-game-ui-screen-element]').count(), 0)
  return dialog
}

/** Apply the authored anchors and offsets through the shared Inspector. */
async function placeElement(dialog, { anchor, x, y, width, height }, editField) {
  await combo(dialog, 'Anchor').selectOption(anchor)
  for (const [name, value] of [['X offset', x], ['Y offset', y], ['Width', width], ['Height', height]]) {
    await editField(dialog, name, value)
  }
}

/** Write a native multiline field by moving focus through the ordinary form. */
async function setMultiline(dialog, name, value) {
  const control = field(dialog, name)
  await control.fill(value)
  await control.press('Tab')
}

/** Add a native Button layer and test the separate visible and accessible names. */
async function authorButton(dialog, view, { enter, editField }) {
  await enter(button(dialog, 'Add Button'))
  await editField(dialog, 'Layer name', view.label)
  await editField(dialog, 'Accessible name', view.label)
  await editField(dialog, 'Tab order', view.order)
  await placeElement(dialog, view, editField)
  await setMultiline(dialog, 'Button label', view.text)
  await editField(dialog, 'Background color', view.color)
  if (view.fontSize) await editField(dialog, 'Font size', view.fontSize)
  const action = combo(dialog, 'On activate')
  assert.equal(await action.inputValue(), '')
  return action
}

/** Author both Pause roles, prove stable buttons, and round-trip the original
 * portable project. One Game Settings Apply owns both role assignments. */
export async function authorPauseScreens(api) {
  const { application, page, fixture, directory, chooseCommand, enter, tabTo, compact,
    verifyFocus, editField, dismissToasts, saveProject, capture } = api
  const { ids, window } = await openPauseFixture(api)
  const restoreWide = async () => {
    await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1440, 900) })
    await page.waitForFunction(() => innerWidth >= 1400)
  }
  let dialog = await newScreen(page, hudName, 'hud', enter)
  const pauseAction = await authorButton(dialog, { label: pauseLabel, text: 'Duraklat', order: 0, anchor: 'right-top',
    x: 36, y: 32, width: 250, height: 104, color: '#245ca4' }, api)
  await pauseAction.selectOption('pause')
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })

  dialog = await newScreen(page, pauseName, 'pause', enter)
  await combo(dialog, 'Resolution preset').selectOption('portrait')
  await editField(dialog, 'Safe area top', 7)
  await editField(dialog, 'Safe area right', 11)
  await enter(button(dialog, 'Add Text'))
  await setMultiline(dialog, 'Text content', 'Oyun duraklatıldı')
  await editField(dialog, 'Font size', 58)
  await placeElement(dialog, { anchor: 'left-top', x: 40, y: 25, width: 800, height: 85 }, editField)
  await enter(button(dialog, 'Add 2D Source'))
  await combo(dialog, '2D composition').selectOption({ label: artName })
  await enter(button(dialog, 'Add Layer'))
  await placeElement(dialog, { anchor: 'left-bottom', x: 40, y: 140, width: 360, height: 104 }, editField)
  const alternateAction = await authorButton(dialog, { label: alternateLabel, text: 'Sürdür', order: 80, anchor: 'right-top',
    x: 48, y: 342, width: 700, height: 135, color: '#274465' }, api)
  await alternateAction.selectOption('resume')
  const primaryAction = await authorButton(dialog, { label: resumeLabel, text: 'Hazır olduğunda kaldığın yerden oyuna devam et',
    order: 20, anchor: 'right-top', x: 48, y: 120, width: 700, height: 174, color: primaryColor, fontSize: 54 }, api)
  await compact(application, page)
  await tabTo(page, primaryAction)
  await verifyFocus(page, primaryAction)
  await primaryAction.selectOption('resume')
  await verifyFocus(page, primaryAction)
  await capture(application, page, directory, '01-interaction-200.png')
  await restoreWide()
  await enter(button(dialog, 'Undo'))
  assert.equal(await primaryAction.inputValue(), '')
  await enter(button(dialog, 'Redo'))
  assert.equal(await primaryAction.inputValue(), 'resume')
  await capture(application, page, directory, '02-pause-design.png')
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })
  const before = (await saveProject(application, page, join(fixture, 'before-pause-assignment.chorono.json'))).editorSession.gameWorkspace
  const hud = before.present.uiScreens.find(screen => screen.role === 'hud')
  const pause = before.present.uiScreens.find(screen => screen.role === 'pause')
  assert.ok(hud && pause)
  assert.deepEqual(hud.elements.map(layer => [layer.kind, layer.action, layer.accessibleName]), [['button', 'pause', pauseLabel]])
  assert.deepEqual([pause.display.width, pause.display.height], [1080, 1920])
  assert.deepEqual(pause.safeArea, { top: .07, right: .11, bottom: .05, left: .05 })
  assert.deepEqual(pause.elements.filter(layer => layer.kind === 'button')
    .map(layer => [layer.action, layer.accessibleName, layer.tabOrder]), [['resume', alternateLabel, 80], ['resume', resumeLabel, 20]])
  assert.deepEqual(pause.elements.filter(layer => layer.kind === 'composition').map(layer => layer.compositionId), [ids.composition])

  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = gameSettings(page)
  await enter(button(settings, 'Gameplay'))
  const assignedPause = combo(settings, 'Pause screen')
  await combo(settings, 'HUD screen').selectOption(hud.id)
  await compact(application, page)
  await tabTo(page, assignedPause)
  await assignedPause.selectOption(pause.id)
  await verifyFocus(page, assignedPause)
  await capture(application, page, directory, '03-pause-settings-200.png')
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  await restoreWide()

  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(button(explorer, 'Undo'))
  const undone = await saveProject(application, page, join(fixture, 'pause-assignment-undone.chorono.json'))
  assert.deepEqual(undone.editorSession.gameWorkspace.present, before.present)
  await enter(button(explorer, 'Redo'))
  const path = join(fixture, 'pause-authored.chorono.json')
  const saved = await saveProject(application, page, path)
  const workspace = saved.editorSession.gameWorkspace
  assert.deepEqual(workspace.past.at(-1), before.present)
  assert.equal(workspace.present.games[0].settings.hudScreenId, hud.id)
  assert.equal(workspace.present.games[0].settings.pauseScreenId, pause.id)
  await openHudFile(page, path, { chooseCommand, enter })
  await dismissToasts(page)
  await chooseCommand(page, 'Game', 'Game Settings…')
  await enter(button(settings, 'Gameplay'))
  assert.equal(await assignedPause.inputValue(), pause.id)
  await enter(button(settings, 'Open Pause Screen'))
  await screenDialog(page).waitFor()
  await enter(button(screenDialog(page), resumeLabel))
  assert.equal(await combo(screenDialog(page), 'On activate').inputValue(), 'resume')
  assert.equal(await field(screenDialog(page), 'Accessible name').inputValue(), resumeLabel)
  await enter(button(screenDialog(page), 'Close'))
  return { ids: { ...ids, hud: hud.id, pause: pause.id }, screens: [hud, pause], workspace }
}

/** Count presentation callbacks independently of any exposed simulation tick. */
async function presentFrames(page, frames) {
  await page.evaluate(count => new Promise(resolve => {
    function present() { if (--count === 0) resolve(); else requestAnimationFrame(present) }
    requestAnimationFrame(present)
  }), frames)
}

/** Capture simulation time and the committed player position exposed by the live viewport. */
async function runtimeSample(runtime) {
  const result = await runtime.evaluate(node => ({
    tick: Number(node.dataset.gameTick), x: Number(node.dataset.gamePlayerX), y: Number(node.dataset.gamePlayerY),
  }))
  assert.ok(Number.isInteger(result.tick) && Number.isFinite(result.x) && Number.isFinite(result.y), JSON.stringify(result))
  return result
}

/** A world frame can advance while the native button retains focus. Wait for an
 * actual committed tick before checking for stale input re-arming. */
async function waitForTick(page, runtime, target) {
  await page.waitForFunction(({ node, target }) => Number(node.dataset.gameTick) >= target,
    { node: await runtime.elementHandle(), target })
}

/** Compare the visible fill and input surfaces from real backing pixels. */
async function verifyPaintedButton(canvas, control) {
  const result = await control.evaluate((node, surface) => {
    const region = node.getBoundingClientRect()
    const viewport = surface.getBoundingClientRect()
    const scale = Math.min(viewport.width / 1080, viewport.height / 1920)
    const hitX = region.left + region.width / 2
    const hitY = region.top + region.height / 2
    const hit = node.ownerDocument.elementFromPoint(hitX, hitY)
    const x = offset => Math.round((region.left + region.width * offset - viewport.left) * surface.width / viewport.width)
    const y = offset => Math.round((region.top + region.height * offset - viewport.top) * surface.height / viewport.height)
    const context = surface.getContext('2d')
    const pixels = context.getImageData(x(.04), y(.91), 1, 1).data
    const width = x(.92) - x(.08), height = y(.94) - y(.06)
    const { data } = context.getImageData(x(.08), y(.06), width, height)
    let textLines = 0, hasInk = false
    for (let row = 0; row < height; row++) {
      let rowHasInk = false
      for (let column = 0; column < width; column++) {
        const offset = (row * width + column) * 4
        if (data[offset] > 203 && data[offset + 1] > 170 && data[offset + 2] > 188 && data[offset + 3] === 255) {
          rowHasInk = true
          break
        }
      }
      if (rowHasInk && !hasInk) textLines++
      hasInk = rowHasInk
    }
    const expectedX = (viewport.width - 1080 * scale) / 2 + (1080 * .89 - 700 - 48) * scale
    const expectedY = (viewport.height - 1920 * scale) / 2 + (1920 * .07 + 120) * scale
    return { width: region.width, height: region.height, hit: node.contains(hit), rgba: [...pixels], textLines,
      positionError: [region.left - viewport.left - expectedX, region.top - viewport.top - expectedY,
        region.width - 700 * scale, region.height - 174 * scale] }
  }, await canvas.elementHandle())
  assert.equal(result.hit, true)
  assert.ok(result.width > 20 && result.height > 16, JSON.stringify(result))
  assert.ok(result.positionError.every(value => Math.abs(value) <= 1.5), JSON.stringify(result))
  assert.deepEqual(result.rgba, [181, 70, 110, 255])
  assert.equal(result.textLines, 2, 'Both lines of the authored label were painted.')
  return result
}

/** The pause artwork has a moving stripe while the scene is frozen. Sample
 * visible pixels instead of treating an animation-clock attribute as output. */
async function waitForAnimation(page, canvas, before) {
  await page.waitForFunction(({ canvas, before }) => canvas.toDataURL() !== before,
    { canvas: await canvas.elementHandle(), before })
}

/** Measure the actual location of an independently colored Actor on standalone
 * output. The source camera is fixed, so any stale movement changes the bounds. */
async function paintedPlayer(canvas) {
  const bounds = await canvas.evaluate((canvas, color) => {
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    const rgb = color.match(/\w{2}/g).map(value => Number.parseInt(value, 16))
    let left = width, right = -1, top = height, bottom = -1
    for (let index = 0; index < data.length; index += 4) {
      if (!rgb.every((value, offset) => data[index + offset] === value)) continue
      const x = (index / 4) % width
      const y = Math.floor(index / 4 / width)
      left = Math.min(left, x); right = Math.max(right, x)
      top = Math.min(top, y); bottom = Math.max(bottom, y)
    }
    return [left, top, right, bottom]
  }, playerColor)
  assert.ok(bounds[2] > bounds[0] && bounds[3] > bounds[1], 'The painted player must be visible under the Pause screen.')
  return bounds
}

/** Hold two movement keys and interact while paused, then prove key repeats
 * cannot move the Actor after Resume. A fresh input still advances motion. */
async function verifyPauseCycle({ page, focusTarget, runtime, canvas, health, actorSample, capture }) {
  const pause = gameButton(page, 'pause', pauseLabel)
  const resume = gameButton(page, 'resume', resumeLabel)
  const alternate = gameButton(page, 'resume', alternateLabel)
  await pause.waitFor()
  await focusTarget.focus()
  const initial = await runtimeSample(runtime)
  assert.equal(await health.getAttribute('data-game-ui-health'), '85')
  await page.keyboard.down('KeyD')
  try {
    await page.waitForFunction(({ node, x }) => Number(node.dataset.gamePlayerX) >= x + 9,
      { node: await runtime.elementHandle(), x: initial.x })
    await pause.click()
    await resume.waitFor()
    await page.waitForFunction(node => document.activeElement === node, await resume.elementHandle())
    const frozen = await runtimeSample(runtime)
    assert.ok(frozen.tick > initial.tick && frozen.x > initial.x)
    const frozenActor = await actorSample()
    const hit = await verifyPaintedButton(canvas, resume)
    const still = await canvas.evaluate(canvas => canvas.toDataURL())
    await page.keyboard.down('KeyW')
    try {
      await page.keyboard.press('KeyE')
      await presentFrames(page, 120)
      await waitForAnimation(page, canvas, still)
      assert.deepEqual(await runtimeSample(runtime), frozen)
      assert.deepEqual(await actorSample(), frozenActor)
      await capture()
      await page.keyboard.press('Tab')
      assert.equal(await alternate.evaluate(node => document.activeElement === node), true, 'Authored Tab order advances to the second Resume control.')
      await page.keyboard.press('Shift+Tab')
      assert.equal(await resume.evaluate(node => document.activeElement === node), true)
      await page.keyboard.down('Enter')
      try {
        await resume.waitFor({ state: 'hidden' })
        await page.waitForFunction(node => document.activeElement === node, await pause.elementHandle())
        await page.keyboard.down('Enter')
        await presentFrames(page, 4)
        assert.equal(await pause.isVisible(), true, 'Repeating Enter did not reactivate the restored HUD button.')
      } finally { await page.keyboard.up('Enter') }
      await focusTarget.focus()
      await page.keyboard.down('KeyD')
      await page.keyboard.down('KeyW')
      await waitForTick(page, runtime, frozen.tick + 12)
      const resumed = await runtimeSample(runtime)
      assert.equal(resumed.x, frozen.x)
      assert.equal(resumed.y, frozen.y)
      assert.equal(await health.getAttribute('data-game-ui-health'), '85', 'Interact while paused did not reach the world.')
      await page.keyboard.press('KeyE')
      await page.waitForFunction(node => node.dataset.gameUiHealth === '92', await health.elementHandle())
      return { initial, frozen, resumed, frozenActor, hit, pausedPresentationFrames: 120, restoredAuthoredFocus: true,
        interactionHealth: { afterPausedInput: 85, afterFreshInput: 92 } }
    } finally { await page.keyboard.up('KeyW') }
  } finally { await page.keyboard.up('KeyD') }
}

/** Exercise the authored actions in the live Editor instead of debugger transport. */
export async function verifyPauseScreenEditor({ page, ids, enter, capture }) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const focusTarget = viewport.getByRole('group', { name: 'Game input viewport', exact: true })
  const canvas = viewport.locator(`canvas[data-game-ui-screen="${ids.pause}"]`)
  const health = viewport.locator(`canvas[data-game-ui-screen="${ids.hud}"]`)
  const actor = viewport.locator(`[data-game-actor="${ids.player}"]`)
  const play = button(viewport, 'Play')
  await page.waitForFunction(node => !node.disabled, await play.elementHandle())
  await enter(play)
  const result = await verifyPauseCycle({ page, focusTarget, runtime: focusTarget, canvas, health, capture,
    actorSample: () => actor.evaluate(node => [node.style.left, node.style.top]) })
  await page.keyboard.down('KeyD')
  try {
    await page.waitForFunction(({ node, x }) => Number(node.dataset.gamePlayerX) >= x + 9,
      { node: await focusTarget.elementHandle(), x: result.resumed.x })
  } finally { await page.keyboard.up('KeyD') }
  await enter(button(viewport, 'Stop'))
  await canvas.waitFor({ state: 'hidden' })
  return { ...result, freshKeyMoved: true }
}

/** Author the Pause condition with native graph controls. Validate the request
 * held behind an armed breakpoint, then hand off to the authored Pause UI. */
export async function authorVisualCodePause({ application, page, fixture, directory, enter, capture, showPanel, saveProject }) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  const tab = name => dialog.getByRole('tab', { name, exact: true })
  const wire = async (source, target) => { await enter(button(dialog, source)); await enter(button(dialog, target)) }
  const close = async () => { await enter(button(dialog, 'Close Visual Code')); await dialog.waitFor({ state: 'hidden' }) }
  await enter(button(explorer, 'Health sensor'))
  await showPanel(page, 'Game Inspector', inspector)
  await enter(button(inspector, 'Open Visual Code'))
  await enter(button(dialog, 'Add Pause Game'))
  await enter(button(dialog, 'Add Branch'))
  await enter(button(dialog, 'Add Boolean constant'))
  await wire('Connect Boolean constant Result output', 'Connect to Branch Condition input')
  await wire('Connect On Enter', 'Connect to Branch')
  await wire('Connect Branch True', 'Connect to Pause Game')
  await enter(button(dialog, 'Validate'))
  await dialog.getByText('IR v2 · 3 instructions · 2 connected events', { exact: true }).waitFor()
  await dialog.getByText('Graph and 1 binding validated.', { exact: true }).waitFor()
  await enter(button(dialog, 'Fit Graph'))
  await enter(button(dialog, 'Pause Game'))
  await capture(application, page, directory, '05-visual-code-pause.png')
  await enter(tab('Trace'))
  await enter(button(dialog, 'Capture Trace'))
  await enter(tab('Breakpoints'))
  await enter(button(dialog, 'Add Breakpoint'))
  await close()
  const saved = await saveProject(application, page, join(fixture, 'visual-code-pause.chorono.json'))
  const workspace = saved.editorSession.gameWorkspace
  const graph = workspace.present.behaviorGraphs.find(item => item.id === 'interact-health')
  const pause = graph.nodes.find(node => node.type === 'pauseGame')
  const branch = graph.nodes.find(node => node.id === graph.entries.enter)
  assert.equal(branch.type, 'branchCondition')
  assert.equal(branch.ifTrue, pause.id)
  assert.equal(graph.dataNodes.find(node => node.type === 'booleanConstant').value, true)
  assert.equal(graph.dataLinks.length, 1)

  const play = button(viewport, 'Play')
  await page.waitForFunction(node => !node.disabled, await play.elementHandle())
  await enter(play)
  const runtime = viewport.getByRole('group', { name: 'Game input viewport', exact: true })
  const resume = gameButton(page, 'resume', resumeLabel)
  await viewport.getByLabel('Breakpoint hit', { exact: true }).waitFor()
  assert.equal((await runtimeSample(runtime)).tick, 1)
  assert.equal(await resume.count(), 0)
  await enter(button(viewport, 'Inspect breakpoint'))
  await enter(tab('Trace'))
  const trace = dialog.getByRole('list', { name: 'Captured instructions', exact: true })
  await button(trace, 'Focus Pause Game at tick 1').waitFor()
  assert.equal(await button(trace, 'Focus Pause Game at tick 1').count(), 1)
  const requests = dialog.getByRole('list', { name: 'Committed Game Flow requests', exact: true })
  await button(requests, 'Focus Pause Game request at tick 1').waitFor()
  assert.equal(await requests.locator('[data-game-flow-request="pause"]').count(), 1)
  await capture(application, page, directory, '06-visual-code-pause-trace.png')
  const transport = dialog.getByRole('group', { name: 'Runtime controls', exact: true })
  await enter(button(transport, 'Resume'))
  await dialog.getByText('Game paused · Pause screen open', { exact: true }).waitFor()
  assert.equal(await button(transport, 'Step').isDisabled(), true)
  await close()
  const paused = await verifyVisualCodePauseCycle(page, runtime)
  await capture(application, page, directory, '07-visual-code-play-paused.png')
  await enter(resume)
  await waitForTick(page, runtime, 13)
  await enter(button(viewport, 'Stop'))
  const unchanged = await saveProject(application, page, join(fixture, 'visual-code-pause-after-play.chorono.json'))
  assert.deepEqual(unchanged.editorSession.gameWorkspace, workspace)
  return { workspace, paused, graphId: graph.id, nodeId: pause.id, breakpointPrecedence: true, sourceUnchanged: true }
}

/** Check the authored Pause landed at its Enter tick with the initial pose.
 * The presentation loop continues while a later simulation tick is withheld. */
async function verifyVisualCodePauseCycle(page, runtime) {
  const resume = gameButton(page, 'resume', resumeLabel)
  await resume.waitFor()
  const paused = await runtimeSample(runtime)
  assert.deepEqual(paused, { tick: 1, x: 320, y: 270 })
  await presentFrames(page, 120)
  assert.deepEqual(await runtimeSample(runtime), paused)
  return paused
}

/** Start the exact authored package without debugger state from the editor. */
export async function verifyVisualCodePausePlayer(page, screenshot) {
  await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await button(page, 'Start').click()
  const canvas = page.locator('canvas#viewport')
  const paused = await verifyVisualCodePauseCycle(page, canvas)
  await page.screenshot({ path: screenshot })
  const resume = gameButton(page, 'resume', resumeLabel)
  await resume.press('Enter')
  await resume.waitFor({ state: 'hidden' })
  await waitForTick(page, canvas, 13)
  return { paused, resumed: await runtimeSample(canvas), presentationFrames: 120 }
}

/** Reuse the same real player event path for pointer/touch and one standard
 * controller report. Controller software is simulated by the browser fixture. */
export async function verifyPauseScreenPlayer(page, directory, host, start = true) {
  if (start) {
    await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
    await button(page, 'Start').click()
  }
  const viewport = page.locator('canvas#viewport')
  const resume = gameButton(page, 'resume', resumeLabel)
  const alternate = gameButton(page, 'resume', alternateLabel)
  const pause = gameButton(page, 'pause', pauseLabel)
  const result = await verifyPauseCycle({ page, focusTarget: viewport, runtime: viewport, canvas: viewport, health: viewport,
    actorSample: () => paintedPlayer(viewport), capture: () => page.screenshot({ path: join(directory, `${host}-paused.png`) }) })

  const activate = async locator => host === 'chromium' ? locator.tap() : locator.click()
  await activate(pause)
  await resume.waitFor()
  const pointerPaused = await runtimeSample(viewport)
  await activate(resume)
  await resume.waitFor({ state: 'hidden' })
  await waitForTick(page, viewport, pointerPaused.tick + 3)
  await pause.waitFor()
  assert.equal((await runtimeSample(viewport)).x, pointerPaused.x)

  await viewport.focus()
  await page.keyboard.press('Escape')
  await resume.waitFor()
  await page.evaluate(() => {
    let pressed = -1
    window.choronoPauseSmokePad = index => { pressed = index }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      mapping: 'standard', connected: true, index: 0, id: 'Pause smoke standard pad', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: index === pressed, value: Number(index === pressed) })),
    }] })
  })
  const setPad = async index => {
    await page.evaluate(index => window.choronoPauseSmokePad(index), index)
    await presentFrames(page, 4)
  }
  try {
    await setPad(-1)
    await setPad(13)
    await page.waitForFunction(node => document.activeElement === node, await alternate.elementHandle())
    await setPad(-1)
    const controllerPaused = await runtimeSample(viewport)
    await setPad(0)
    await resume.waitFor({ state: 'hidden' })
    await page.waitForFunction(node => document.activeElement === node, await viewport.elementHandle())
    await waitForTick(page, viewport, controllerPaused.tick + 12)
    assert.equal(await resume.isVisible(), false)
    assert.equal((await runtimeSample(viewport)).x, controllerPaused.x)
  } finally {
    await page.evaluate(() => { delete navigator.getGamepads; delete window.choronoPauseSmokePad })
  }
  return { ...result, pointer: host === 'chromium' ? 'touch' : 'pointer', standardPad: 'simulated D-pad and South' }
}
