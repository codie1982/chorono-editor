import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { chromium, _electron as electron } from 'playwright'
import { chooseCommand, finishNumericPrimitive, saveProject, smokePort } from '../smoke.mjs'
import { ProjectStore } from '../project/store.cjs'
import { verifyVisualCodeDebugger } from './visual-code-debug-smoke.mjs'
import { authorTypedGrip, verifyTypedGripPlayer } from './typed-grip-smoke.mjs'
import { authorAnimationController, verifyAnimationControllerPlayer } from './animation-controller-smoke.mjs'
import { verifyAnimationEventPlayer, verifyAnimationEvents } from './animation-events-smoke.mjs'
import { verifyEditorPrefab, verifyReopenedPrefab } from './prefab-smoke.mjs'
import { verifyEditorTileMap, verifyTileMapPlayer } from './tilemap-smoke.mjs'
import { authorSideScroller, verifySideScrollerPlayer } from './side-scroller-smoke.mjs'
import { authorInputMap, openInputProject, seedSharedInputGame, verifyMappedEditor, verifyMappedPlayer, verifyPreviewInput } from './input-map-smoke.mjs'
import { authorCameraFollow, setPortraitCameraDesign, usePortraitPreview, verifyCameraInEditor, verifyStandaloneCamera } from './camera-follow-smoke.mjs'
import { authorHud, verifyEditorHud, verifyStandaloneHud } from './hud-smoke.mjs'
import { authorParticleEmitters, verifyParticlePlayer } from './particle-emitter-smoke.mjs'
import { authorLight2D, verifyLight2DPlayer } from './light2d-smoke.mjs'
import { authorUiScreen, verifyReopenedUiScreen } from './ui-screen-smoke.mjs'
import { authorUiScreenHud, verifyEditorUiScreenHud, verifyStandaloneUiScreenHud } from './ui-screen-hud-smoke.mjs'
import { authorPauseScreens, authorVisualCodePause, verifyPauseScreenEditor, verifyPauseScreenPlayer, verifyVisualCodePausePlayer } from './pause-screen-smoke.mjs'
import { authorAndVerifyMainMenu, verifyReopenedMainMenu } from './main-menu-smoke.mjs'
import { verifyEditorFlowSlots } from './new-flow-smoke.mjs'
import { authorCompositionHud, verifyCompositionHud } from './composition-hud-smoke.mjs'
import { verifyCompositionImport } from './composition-import-smoke.mjs'
import { verifyIKEditor } from './ik-editor-smoke.mjs'
import { authorIKTargets, verifyIKTargetsPlayer } from './ik-targets-smoke.mjs'
import { authorIKChains } from './ik-chains-smoke.mjs'
import { authorSpeedBlend, verifySpeedBlendPlayer } from './speed-blend-smoke.mjs'

const [target, app, extra] = process.argv.slice(2)
if (!['editor', 'editor-components', 'editor-prefab', 'editor-tilemap', 'editor-actor-parameters', 'editor-tools', 'editor-transform', 'editor-multiselect', 'editor-profiles', 'editor-collision', 'editor-workshop', 'editor-visual-code', 'editor-typed-grip', 'editor-animation-controller', 'editor-animation-events', 'editor-speed-blend', 'editor-side-scroller', 'editor-input-map', 'editor-camera-follow', 'editor-hud', 'editor-emitter', 'editor-light2d', 'editor-ui-screen', 'editor-main-menu', 'editor-flow-slots', 'editor-ui-screen-hud', 'editor-ui-screen-pause', 'editor-composition-hud', 'editor-game-data-hud', 'editor-g1', 'editor-linked-model', 'editor-reimport', 'editor-composition-import', 'editor-ik', 'editor-ik-targets', 'editor-ik-chains', 'editor-web', 'player', 'profile-player', 'workshop-player'].includes(target) || !app || extra) {
  throw new Error('Usage: node packages/desktop/game/smoke.mjs editor|editor-components|editor-prefab|editor-tilemap|editor-tools|editor-transform|editor-multiselect|editor-profiles|editor-collision|editor-workshop|editor-visual-code|editor-typed-grip|editor-animation-controller|editor-animation-events|editor-speed-blend|editor-side-scroller|editor-input-map|editor-camera-follow|editor-hud|editor-emitter|editor-light2d|editor-ui-screen|editor-main-menu|editor-flow-slots|editor-ui-screen-hud|editor-ui-screen-pause|editor-composition-hud|editor-game-data-hud|editor-g1|editor-linked-model|editor-reimport|editor-composition-import|editor-ik|editor-ik-targets|editor-ik-chains|player <application.app>, editor-web <local URL>, or profile-player|workshop-player <exported.chorono-game.zip>')
}
const standaloneExport = target === 'profile-player' || target === 'workshop-player'
const fixture = await realpath(await mkdtemp(join(tmpdir(), 'chorono-game-electron-')))
const screenshots = fileURLToPath(new URL('../../../build/desktop/game-qa/', import.meta.url))
const projectName = 'Game Package A Smoke'
const gameName = 'Valley Gate Smoke'
const libraryDefinition = 'Gate Source'
await mkdir(screenshots, { recursive: true })

/** Launch one packaged target with isolated recovery and a fresh native loopback host. */
async function launchPackaged(profile, bundle = app) {
  const directory = join(resolve(bundle), 'Contents', 'MacOS')
  const executables = await readdir(directory)
  assert.equal(executables.length, 1, 'Expected a single bundled application executable.')
  return electron.launch({
    executablePath: join(directory, executables[0]),
    args: [`--user-data-dir=${profile}`],
    env: { ...process.env, CHORONO_DESKTOP_SMOKE_PORT: await smokePort(), CHORONO_ANALYTICS_DISABLED: '1' },
  })
}

/** Show startup and runtime errors from each fresh editor window. */
async function editorPage(application, errors) {
  const page = await application.firstWindow({ timeout: 45_000 })
  page.setDefaultTimeout(20_000)
  page.on('pageerror', error => errors.push(error.message))
  return page
}

/** Route a single native picker result while leaving all real project commands enabled. */
async function chooseNativeFolder(application, path) {
  await application.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [path] }
    }
  }, path)
}

/** Use the control's native keyboard action and verify focus follows the target. */
async function enter(locator) {
  await locator.focus()
  assert.equal(await locator.evaluate(node => node.ownerDocument.activeElement === node), true)
  await locator.press('Enter')
}

/** Reach a newly available control through the page's unmodified tab order. */
async function tabTo(page, destination, key = 'Tab') {
  for (let step = 0; step < 100; step++) {
    if (await destination.evaluate(node => node.ownerDocument.activeElement === node)) return
    await page.keyboard.press(key)
  }
  assert.fail(`${destination} could not be reached through the tab order.`)
}

/** Change the actual Electron content size and browser zoom, not the scene camera. */
async function setWorkArea(application, page) {
  const window = await application.browserWindow(page)
  await window.evaluate(browserWindow => {
    browserWindow.setContentSize(820, 560)
    browserWindow.webContents.setZoomFactor(2)
  })
  assert.equal(await window.evaluate(browserWindow => browserWindow.webContents.getZoomFactor()), 2)
  await page.waitForFunction(() => innerWidth <= 420 && innerHeight <= 290)
}

/** The narrow workbench tabs its side panels, while the wide layout keeps both open. */
async function showGamePanel(page, title, panel) {
  if (!await panel.isVisible()) await enter(page.getByRole('tab', { name: title, exact: true }))
  await panel.waitFor()
}

/** Select an authored stack row before using its registered Inspector fields. */
async function selectComponent(inspector, label) {
  const row = inspector.getByRole('button', { name: `Select ${label}`, exact: true })
  await enter(row)
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
}

/** Open the catalogue through the actual Inspector control. */
async function openComponentPicker(page, inspector) {
  await enter(inspector.getByRole('button', { name: 'Add Component', exact: true }))
  const dialog = page.getByRole('dialog', { name: 'Add Component', exact: true })
  await dialog.waitFor()
  return dialog
}

/** Search and commit one component through the real modal and project command. */
async function addComponent(page, inspector, label, check) {
  const dialog = await openComponentPicker(page, inspector)
  const search = dialog.getByLabel('Search components', { exact: true })
  await search.fill(label)
  await search.press('ArrowDown')
  const option = dialog.getByRole('button', { name: label, exact: true })
  assert.equal(await option.evaluate(node => node.ownerDocument.activeElement === node), true)
  await page.keyboard.press('Enter')
  if (check) await check(dialog)
  await enter(dialog.getByRole('button', { name: 'Add', exact: true }))
  await dialog.waitFor({ state: 'hidden' })
  const selection = inspector.getByRole('button', { name: `Select ${label}`, exact: true })
  await page.waitForFunction(node => node.getAttribute('aria-pressed') === 'true' && node.ownerDocument.activeElement === node,
    await selection.elementHandle())
}

/** Read a ScrubInput after the editor commits or restores its source value. */
async function componentNumber(page, inspector, label, expected) {
  const field = inspector.getByRole('textbox', { name: label, exact: true })
  await page.waitForFunction(({ input, expected }) => Number(input.value) === expected,
    { input: await field.elementHandle(), expected })
}

/** Use the Scene Inspector's normal input route for names and numeric edits. */
async function editInspectorField(inspector, label, value) {
  const input = inspector.getByRole('textbox', { name: label, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

/** Capture the actual Electron window. This preserves native page zoom in evidence. */
async function captureGameWindow(application, page, directory, name) {
  const window = await application.browserWindow(page)
  const png = await window.evaluate(async browserWindow => (await browserWindow.webContents.capturePage()).toPNG().toString('base64'))
  await writeFile(join(directory, name), Buffer.from(png, 'base64'))
}

/** Create the first Game under this project, retaining the wizard's authored defaults. */
async function runGameSetup(page, title = gameName, { landscapeProfile = false, sideScroller = false, captureDefaults, inputPreset } = {}) {
  const setup = page.getByRole('dialog', { name: 'Game Setup', exact: true })
  await setup.waitFor()
  assert.equal(await setup.getByRole('radio', { name: /Blank 2D/ }).isChecked(), true)
  assert.equal(await setup.getByRole('radio', { name: /Blank 3D/ }).isDisabled(), true)
  if (sideScroller) await setup.getByRole('radio', { name: /^Side Scroller/ }).check()
  const next = setup.getByRole('button', { name: 'Next', exact: true })
  await tabTo(page, next)
  await page.keyboard.press('Enter')
  const name = setup.getByRole('textbox', { name: 'Game name', exact: true })
  await tabTo(page, name)
  await name.fill(title)
  if (landscapeProfile) {
    const profile = setup.getByRole('combobox', { name: 'Default level profile', exact: true })
    assert.equal(await profile.inputValue(), '2d')
    assert.equal(await profile.locator('option[value="3d"]').isDisabled(), true)
  }
  await setup.getByRole('combobox', { name: 'Resolution preset', exact: true }).selectOption(landscapeProfile ? 'landscape' : 'portrait')
  if (sideScroller) {
    const physics = setup.getByRole('combobox', { name: 'Default physics preset', exact: true })
    assert.equal(await physics.inputValue(), 'side-scroller')
    if (captureDefaults) await physics.evaluate(control => control.scrollIntoView({ block: 'center' }))
    await captureDefaults?.()
  }
  if (inputPreset) {
    const controls = setup.getByRole('combobox', { name: 'Input preset', exact: true })
    await controls.selectOption(inputPreset)
    if (captureDefaults) {
      await controls.evaluate(control => control.scrollIntoView({ block: 'center' }))
      await captureDefaults()
    }
  }
  await enter(next)
  await setup.getByText(landscapeProfile ? '1920 × 1080 px' : '1080 × 1920 px', { exact: true }).waitFor()
  await setup.getByText('Current project / Game', { exact: true }).waitFor()
  await enter(setup.getByRole('button', { name: 'Create Game', exact: true }))
  await setup.waitFor({ state: 'hidden' })
}

/** Reopen the same game defaults from the application menu and apply an undoable display edit. */
async function exerciseGameSettings(page) {
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  const search = settings.getByRole('searchbox', { name: 'Search Game Settings', exact: true })
  const preset = settings.getByRole('combobox', { name: 'Resolution preset', exact: true })
  await search.fill('resolution')
  await preset.waitFor()
  assert.equal(await preset.inputValue(), 'portrait')
  await preset.selectOption('landscape')
  await enter(settings.getByRole('button', { name: 'Apply', exact: true }))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(settings.getByRole('button', { name: 'Cancel', exact: true }))
  await settings.waitFor({ state: 'hidden' })
  await page.getByLabel('Game preview status').getByText('1920 × 1080', { exact: true }).waitFor()
}

/** Verify editor presentation settings, a square preview frame and the separation of display FPS and ticks. */
async function exerciseViewportSettings(workspace, page) {
  const status = workspace.getByLabel('Game preview status')
  const settingsButton = workspace.getByRole('button', { name: 'Viewport Settings', exact: true })
  const settings = page.getByRole('dialog', { name: 'Viewport Settings', exact: true })
  await enter(settingsButton)
  const view = settings.getByRole('combobox', { name: 'View', exact: true })
  assert.equal(await view.locator('option[value="3d"]').isDisabled(), true)
  await view.selectOption('2.5d')
  await enter(settings.getByRole('button', { name: 'Done', exact: true }))
  await status.getByText('2.5D', { exact: true }).waitFor()
  await enter(settingsButton)
  await view.selectOption('2d')
  const realtime = settings.getByRole('checkbox', { name: 'Realtime editing', exact: true })
  await realtime.uncheck()
  await enter(settings.getByRole('button', { name: 'Done', exact: true }))
  await status.getByText('— FPS', { exact: true }).waitFor()
  await enter(settingsButton)
  await realtime.check()
  await enter(settings.getByRole('button', { name: 'Done', exact: true }))
  await status.getByText(/^[1-9]\d* FPS$/).waitFor()

  const previewButton = workspace.getByRole('button', { name: 'Preview device', exact: true })
  const preview = page.getByRole('dialog', { name: 'Game Preview Settings', exact: true })
  const resolution = preview.getByRole('combobox', { name: 'Preview resolution', exact: true })
  await enter(previewButton)
  await resolution.selectOption('square')
  await enter(preview.getByRole('button', { name: 'Done', exact: true }))
  await status.getByText('1080 × 1080', { exact: true }).waitFor()
  const stage = workspace.getByRole('group', { name: 'Game input viewport' }).locator('[data-panning]')
  assert.ok(await stage.evaluate(element => {
    const { width, height } = element.getBoundingClientRect()
    return width > 0 && Math.abs(width - height) <= 1
  }), 'The preview frame must have a square aspect ratio.')
  await enter(previewButton)
  await resolution.selectOption('design')
  await enter(preview.getByRole('button', { name: 'Done', exact: true }))
  await status.getByText('1920 × 1080', { exact: true }).waitFor()
  await enter(workspace.getByRole('group', { name: 'Game viewport views' }).getByRole('button', { name: 'Scene', exact: true }))
}

/** Locate the default full-width lower panel on both wide and compact workbenches. */
async function verifyContentLibraryDock(workspace) {
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  const tab = workspace.getByRole('tab', { name: 'Content Library', exact: true })
  await library.waitFor()
  assert.equal(await tab.getAttribute('aria-selected'), 'true')
  assert.equal(await explorer.getByRole('navigation', { name: 'Content Library sources', exact: true }).count(), 0)
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const [workbenchBox, viewportBox, libraryBox] = await Promise.all([workspace.boundingBox(), viewport.boundingBox(), library.boundingBox()])
  assert.ok(workbenchBox && viewportBox && libraryBox && libraryBox.y >= viewportBox.y + viewportBox.height - 1
    && libraryBox.width >= 0.95 * workbenchBox.width, 'Content Library spans the lower dock below the viewport.')
  await enter(tab.locator('..').getByRole('tab', { name: 'Timeline', exact: true }))
  await library.waitFor({ state: 'hidden' })
  await enter(tab)
  await library.waitFor()
  return library
}

/** Create a brand new reusable asset under the GameObjects folder. */
async function createLibraryDefinition(page, library, title = libraryDefinition) {
  const sources = library.getByRole('navigation', { name: 'Content Library sources', exact: true })
  const cards = library.getByRole('list', { name: 'Folder contents', exact: true })
  const actions = library.getByRole('group', { name: 'Content Library actions', exact: true })
  await enter(sources.getByRole('button', { name: 'GameObjects', exact: true }))
  await enter(actions.getByRole('button', { name: 'Add', exact: true }))
  await enter(page.getByRole('menuitem', { name: 'Object definition', exact: true }))
  const create = page.getByRole('dialog', { name: 'New object definition', exact: true })
  const name = create.getByRole('textbox', { name: 'Object definition name', exact: true })
  await name.fill(title)
  await name.press('Enter')
  return cards.getByRole('button', { name: new RegExp(`^${title} Object definition`) })
}

/** Navigate the actual library, change its view, then author one definition in the selected folder. */
async function exerciseContentLibrary(page, library) {
  const sources = library.getByRole('navigation', { name: 'Content Library sources', exact: true })
  const location = library.getByRole('navigation', { name: 'Content Library location', exact: true })
  const cards = library.getByRole('list', { name: 'Folder contents', exact: true })
  const levels = () => location.getByRole('button', { name: 'Levels', exact: true })
  await enter(sources.getByRole('button', { name: 'Levels', exact: true }))
  await cards.getByRole('button', { name: 'Level 1 Level', exact: true }).waitFor()
  assert.equal(await levels().getAttribute('aria-current'), 'location')
  await enter(location.getByRole('button', { name: 'Previous folder', exact: true }))
  assert.equal(await location.getByRole('button', { name: 'Game', exact: true }).getAttribute('aria-current'), 'location')
  await enter(location.getByRole('button', { name: 'Next folder', exact: true }))
  assert.equal(await levels().getAttribute('aria-current'), 'location')
  const search = library.getByRole('searchbox', { name: 'Search library assets', exact: true })
  await search.fill('missing-game-library-item')
  await library.getByText('No matching assets.', { exact: true }).waitFor()
  await search.fill('')
  await enter(library.locator('summary').filter({ hasText: 'Library settings' }))
  await library.getByRole('combobox', { name: 'View', exact: true }).selectOption('columns')
  assert.equal(await cards.getAttribute('data-view'), 'columns')
  const card = await createLibraryDefinition(page, library)
  await card.waitFor()
  await card.press('Space')
  assert.equal(await card.getAttribute('aria-pressed'), 'true')
  await library.getByRole('group', { name: 'Selected asset actions', exact: true })
    .getByRole('button', { name: 'Place in level', exact: true }).waitFor()
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  await enter(workspace.getByRole('tab', { name: 'Asset Details', exact: true }))
  await workspace.getByRole('region', { name: 'Asset details', exact: true }).getByText(libraryDefinition, { exact: true }).waitFor()
  await enter(workspace.getByRole('tab', { name: 'Content Library', exact: true }))
  assert.equal(await card.getAttribute('aria-pressed'), 'true')
  assert.equal(await cards.getAttribute('data-view'), 'columns')
}

/** Exercise Package A authoring with the same controls as a keyboard user. */
async function authorStarterLevel(page, native) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const gameTab = modes.getByRole('button', { name: 'Game', exact: true })
  if (native) await setWorkArea(native, page)
  await gameTab.click({ trial: true })
  assert.ok(await gameTab.evaluate(tab => tab.getBoundingClientRect().right <= innerWidth))
  await enter(gameTab)
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  await runGameSetup(page)
  await exerciseGameSettings(page)
  await exerciseViewportSettings(workspace, page)

  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const sceneObject = name => explorer.getByRole('button', { name, exact: true })
  const collider = inspector.getByRole('textbox', { name: 'Collider width', exact: true })
  const speed = inspector.getByRole('textbox', { name: 'Player speed', exact: true })
  await sceneObject('Level 1').waitFor()
  await exerciseContentLibrary(page, await verifyContentLibraryDock(workspace))
  await enter(sceneObject('Add empty object'))
  const newObject = page.getByRole('dialog', { name: 'New object', exact: true })
  await newObject.getByRole('textbox', { name: 'Object name', exact: true }).press('Enter')
  await showGamePanel(page, 'Game Inspector', inspector)
  await inspector.getByRole('heading', { name: 'Inspector Scene instance', exact: true }).waitFor()
  const objectName = inspector.getByRole('textbox', { name: 'Object name', exact: true })
  await objectName.fill('Player')
  await objectName.press('Enter')
  assert.equal(await collider.count(), 0)
  assert.equal(await speed.count(), 0)
  await addComponent(page, inspector, 'Player motion', async dialog => {
    await dialog.getByText(/Box collider/, { exact: false }).waitFor()
  })
  await speed.waitFor()
  await selectComponent(inspector, 'Box collider')
  await collider.waitFor()
  const player = sceneObject('Player')
  const historyFocus = page.getByRole('tab', { name: 'Game Inspector', exact: true })
  await historyFocus.press('Meta+z')
  await inspector.getByRole('button', { name: 'Select Box collider', exact: true }).waitFor({ state: 'hidden' })
  await inspector.getByRole('button', { name: 'Select Player motion', exact: true }).waitFor({ state: 'hidden' })
  await showGamePanel(page, 'Game Explorer', explorer)
  assert.equal(await player.getAttribute('aria-pressed'), 'true', 'Undo must keep the created object and its selection.')
  await showGamePanel(page, 'Game Inspector', inspector)
  await historyFocus.press('Meta+Shift+z')
  await selectComponent(inspector, 'Box collider')
  await collider.waitFor()
  await selectComponent(inspector, 'Player motion')
  await speed.waitFor()

  await showGamePanel(page, 'Game Explorer', explorer)
  await enter(sceneObject('Add wall'))
  await enter(sceneObject('Add wall'))
  await enter(sceneObject('Add sensor'))
  assert.equal(await explorer.getByRole('button', { name: 'Wall', exact: true }).count(), 2)
  await sceneObject('Sensor').waitFor()
  assert.equal(await workspace.evaluate(region => region.scrollWidth <= region.clientWidth), true,
    'Game workbench must fit the narrow window without horizontal scrolling.')
  const transport = workspace.getByRole('group', { name: 'Game preview controls' })
  const status = workspace.getByLabel('Game preview status')
  await enter(transport.getByRole('button', { name: 'Play', exact: true }))
  await status.getByText('Running instance', { exact: true }).waitFor()
  await status.getByText('Simulation 60 Hz', { exact: true }).waitFor()
  await enter(transport.getByRole('button', { name: 'Pause', exact: true }))
  await status.getByText('Paused', { exact: true }).waitFor()
  const tick = async () => Number((await status.getByText(/^Tick /).textContent()).slice(5))
  const previous = await tick()
  await enter(transport.getByRole('button', { name: 'Step', exact: true }))
  await status.getByText(`Tick ${previous + 1}`, { exact: true }).waitFor()
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  if (native) {
    await captureGameWindow(native, page, screenshots, 'editor-A-200-percent.png')
  } else {
    await page.screenshot({ path: join(screenshots, 'editor-A-web.png') })
  }
}

/** Cancel a genuine unlinked visual draft using the compact picker keyboard path. */
async function cancelComponentDraft(application, page, inspector, directory) {
  const trigger = inspector.getByRole('button', { name: 'Add Component', exact: true })
  await tabTo(page, trigger)
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Add Component', exact: true })
  await dialog.waitFor()
  const search = dialog.getByLabel('Search components', { exact: true })
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await search.elementHandle())
  await search.fill('2D')
  const visual = dialog.getByRole('button', { name: '2D visual', exact: true })
  await search.press('ArrowDown')
  assert.equal(await visual.evaluate(node => node.ownerDocument.activeElement === node), true)
  await page.keyboard.press('Enter')
  const composition = dialog.getByRole('combobox', { name: 'Visual source', exact: true })
  await tabTo(page, composition)
  assert.equal(await composition.inputValue(), '', 'A visual draft must start without a selected composition.')
  assert.equal(await dialog.getByRole('button', { name: 'Add', exact: true }).isDisabled(), true)
  assert.ok(await dialog.evaluate(node => {
    const rect = node.getBoundingClientRect()
    return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
  }), 'The modal must fit the true 200% workbench.')
  await captureGameWindow(application, page, directory, '01-add-component-200-percent.png')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await trigger.elementHandle())
  assert.equal(await inspector.getByRole('button', { name: 'Select 2D visual', exact: true }).count(), 0)
}

/** Author a source before placement, then exercise two independent instances. */
async function authorComponentDefinition(application, page, directory) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  await setWorkArea(application, page)
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, 'Component View Smoke')
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const card = await createLibraryDefinition(page, library)
  await enter(card)
  await inspector.waitFor()
  const name = inspector.getByRole('textbox', { name: 'Definition name', exact: true })
  assert.equal(await name.inputValue(), libraryDefinition)
  await cancelComponentDraft(application, page, inspector, directory)
  await addComponent(page, inspector, 'Box collider')
  await componentNumber(page, inspector, 'Collider width', 160)
  await editInspectorField(inspector, 'Collider height', 56)
  const selected = inspector.getByRole('button', { name: 'Select Box collider', exact: true })
  await selected.press('Meta+z')
  await componentNumber(page, inspector, 'Collider height', 24)
  await selected.press('Meta+Shift+z')
  await componentNumber(page, inspector, 'Collider height', 56)

  const backToScene = inspector.getByRole('button', { name: 'Back to scene', exact: true })
  await enter(backToScene)
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await card.elementHandle())
  await enter(card)
  await inspector.waitFor()
  const compact = workspace.locator('[data-compact]')
  await compact.waitFor()
  const window = await application.browserWindow(page)
  await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1280, 800) })
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  await compact.waitFor({ state: 'detached' })
  const folder = library.getByRole('navigation', { name: 'Content Library location', exact: true })
    .getByRole('button', { name: 'GameObjects', exact: true })
  assert.equal(await folder.getAttribute('aria-current'), 'location', 'Resizing must preserve the Content Library folder.')
  assert.equal(await card.getAttribute('aria-pressed'), 'true', 'Resizing must preserve the selected source card.')
  await componentNumber(page, inspector, 'Collider height', 56)
  await captureGameWindow(application, page, directory, '02-definition-before-placement.png')
  await enter(backToScene)
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await card.elementHandle())

  const place = library.getByRole('group', { name: 'Selected asset actions', exact: true })
    .getByRole('button', { name: 'Place in level', exact: true })
  for (const [name, x, width] of [['Gate A', 350, 180], ['Gate B', 610, 220]]) {
    await enter(place)
    await editInspectorField(inspector, 'Object name', name)
    await editInspectorField(inspector, 'X', x)
    await selectComponent(inspector, 'Box collider')
    await componentNumber(page, inspector, 'Collider height', 56)
    await editInspectorField(inspector, 'Collider width', width)
  }

  const selectActor = async (name) => {
    await enter(explorer.getByRole('button', { name, exact: true }))
    await selectComponent(inspector, 'Box collider')
  }
  await selectActor('Gate A')
  await enter(inspector.getByRole('button', { name: 'Edit definition components', exact: true }))
  await componentNumber(page, inspector, 'Collider width', 160)
  await enter(inspector.getByRole('button', { name: 'Back to scene instance', exact: true }))
  assert.equal(await selected.getAttribute('aria-pressed'), 'true')
  await componentNumber(page, inspector, 'Collider width', 180)

  const apply = 'Apply Collider width to source'
  await enter(inspector.getByRole('button', { name: apply, exact: true }))
  const confirmation = page.getByRole('dialog', { name: apply, exact: true })
  await enter(confirmation.getByRole('button', { name: 'Apply to Source', exact: true }))
  await confirmation.waitFor({ state: 'hidden' })
  await componentNumber(page, inspector, 'Collider width', 180)
  const revert = inspector.getByRole('button', { name: 'Revert Collider width', exact: true })
  await revert.waitFor({ state: 'hidden' })
  await selected.press('Meta+z')
  await revert.waitFor()
  await enter(inspector.getByRole('button', { name: 'Edit definition components', exact: true }))
  await componentNumber(page, inspector, 'Collider width', 160)
  await enter(inspector.getByRole('button', { name: 'Back to scene instance', exact: true }))
  await selected.press('Meta+Shift+z')
  await revert.waitFor({ state: 'hidden' })
  await selectActor('Gate B')
  await componentNumber(page, inspector, 'Collider width', 220)
  await captureGameWindow(application, page, directory, '03-instance-override.png')
  await enter(revert)
  await componentNumber(page, inspector, 'Collider width', 180)
  await selected.press('Meta+z')
  await componentNumber(page, inspector, 'Collider width', 220)
  await selected.press('Meta+Shift+z')
  await componentNumber(page, inspector, 'Collider width', 180)
  await selected.press('Meta+z')
  await componentNumber(page, inspector, 'Collider width', 220)
  return saveFolder(application, page, 'Component View Smoke')
}

/** Verify identity, field ownership and exact history from the native save. */
function verifySavedComponents(data) {
  const workspace = data.editorSession.gameWorkspace
  const [definition] = workspace.present.definitions
  const [level] = workspace.present.levels
  const [collider] = definition.components
  assert.ok(definition.id && collider.id)
  assert.equal(definition.name, libraryDefinition)
  assert.equal(workspace.present.libraryFolders[`definition/${definition.id}`], 'game/game-objects')
  assert.equal(definition.components.length, 1, 'Esc must not leave a visual component behind.')
  assert.deepEqual(collider, { id: collider.id, type: 'boxCollider2d', width: 180, height: 56 })
  assert.deepEqual(level.entities.map(({ name, definitionId, components, transform, componentFieldOverrides }) => ({
    name, definitionId, components, x: transform.x, overrides: componentFieldOverrides ?? [],
  })), [
    { name: 'Gate A', definitionId: definition.id, components: [], x: 350, overrides: [] },
    { name: 'Gate B', definitionId: definition.id, components: [], x: 610,
      overrides: [{ field: 'boxCollider2d.width', value: 220 }] },
  ])
  assert.notEqual(level.entities[0].id, level.entities[1].id)
  const preplacement = workspace.past.filter(state => state?.levels[0]?.entities.length === 0)
    .flatMap(state => state.definitions.filter(item => item.id === definition.id))
    .map(item => item.components)
  assert.deepEqual(preplacement, [
    [],
    [{ ...collider, width: 160, height: 24 }],
    [{ ...collider, width: 160 }],
  ], 'Standalone add and field edit advance history once each. The canceled visual draft adds no snapshot.')
  assert.equal(workspace.future.length, 1)
  assert.deepEqual(workspace.future[0].levels[0].entities[1].componentFieldOverrides ?? [], [])
  return workspace
}

/** Reopen with a fresh Electron profile, inspect the real source and check preserved history. */
async function reopenComponentDefinition(application, page, folder, expected, directory) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await chooseNativeFolder(application, folder)
  const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
  await center.waitFor({ state: 'hidden' })
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  await enter(library.getByRole('navigation', { name: 'Content Library sources' }).getByRole('button', { name: 'GameObjects', exact: true }))
  const card = library.getByRole('list', { name: 'Folder contents' })
    .getByRole('button', { name: new RegExp(`^${libraryDefinition} Object definition`) })
  await card.press('Space')
  await enter(library.getByRole('group', { name: 'Selected asset actions' }).getByRole('button', { name: 'Open source', exact: true }))
  await inspector.waitFor()
  assert.equal(await inspector.getByRole('textbox', { name: 'Definition name', exact: true }).inputValue(), libraryDefinition)
  await selectComponent(inspector, 'Box collider')
  await componentNumber(page, inspector, 'Collider width', 180)
  await enter(inspector.getByRole('button', { name: 'Back to scene', exact: true }))
  await showGamePanel(page, 'Game Explorer', explorer)
  await enter(explorer.getByRole('button', { name: 'Gate B', exact: true }))
  await showGamePanel(page, 'Game Inspector', inspector)
  await selectComponent(inspector, 'Box collider')
  await componentNumber(page, inspector, 'Collider width', 220)
  await captureGameWindow(application, page, directory, '04-fresh-profile-reopen.png')
  const roundtrip = await saveProject(application, page, join(fixture, 'components-reopened.chorono.json'))
  assert.deepEqual(roundtrip.editorSession.gameWorkspace, expected)

  await addComponent(page, inspector, 'Trigger')
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  await enter(modes.getByRole('button', { name: '2D Graphics', exact: true }))
  await enter(modes.getByRole('button', { name: 'Game', exact: true }))
  await showGamePanel(page, 'Game Inspector', inspector)
  assert.equal(await inspector.getByRole('textbox', { name: 'Object name', exact: true }).inputValue(), 'Gate B')
  const trigger = inspector.getByRole('button', { name: 'Select Trigger', exact: true })
  assert.equal(await trigger.getAttribute('aria-pressed'), 'true', 'Returning from a source mode restores the same stack row.')
  const picker = await openComponentPicker(page, inspector)
  const find = picker.getByLabel('Search components', { exact: true })
  await find.fill('Player motion')
  await find.press('ArrowDown')
  const motion = picker.getByRole('button', { name: 'Player motion', exact: true })
  assert.equal(await motion.evaluate(node => node.ownerDocument.activeElement === node), true,
    'The keyboard must reach an unavailable role so its reason can be read.')
  assert.equal(await motion.getAttribute('aria-disabled'), 'true')
  assert.match(await motion.evaluate(node => node.ownerDocument.getElementById(node.getAttribute('aria-describedby'))?.textContent ?? ''),
    /Trigger conflicts with Player motion./)
  await page.keyboard.press('Enter')
  assert.equal(await picker.getByRole('button', { name: 'Add', exact: true }).isDisabled(), true)
  await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'hidden' })
  await trigger.press('Meta+z')
  await trigger.waitFor({ state: 'hidden' })
  await enter(inspector.getByRole('button', { name: 'Unpack', exact: true }))
  await selectComponent(inspector, 'Box collider')
  await componentNumber(page, inspector, 'Collider width', 220)
  const detached = await saveProject(application, page, join(fixture, 'components-unpacked.chorono.json'))
  const [definition] = expected.present.definitions
  const [level] = detached.editorSession.gameWorkspace.present.levels
  const [first, second] = level.entities
  assert.deepEqual(first, expected.present.levels[0].entities[0])
  assert.equal(second.id, expected.present.levels[0].entities[1].id)
  assert.equal(second.definitionId, undefined)
  const [collider] = second.components
  assert.notEqual(collider.id, definition.components[0].id)
  assert.deepEqual(collider, { ...definition.components[0], id: collider.id, width: 220 })
  const row = inspector.getByRole('button', { name: 'Select Box collider', exact: true })
  await row.press('Meta+z')
  const restored = await saveProject(application, page, join(fixture, 'components-unpack-undo.chorono.json'))
  assert.deepEqual(restored.editorSession.gameWorkspace.present, expected.present)
}

/** Save through either editor entry point and read the resulting native envelope. */
async function saveFolder(application, page, copyName = projectName, action) {
  if (action) await enter(action)
  else await page.keyboard.press('Meta+s')
  const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await center.getByRole('heading', { name: 'Save as Folder Project', exact: true }).waitFor()
  const name = center.getByRole('textbox', { name: 'Project name', exact: true })
  await tabTo(page, name)
  await name.fill(copyName)
  await chooseNativeFolder(application, fixture)
  await enter(center.getByRole('button', { name: 'Choose Folder…', exact: true }))
  await center.getByText(fixture, { exact: true }).waitFor()
  await enter(center.getByRole('button', { name: 'Save Project Copy', exact: true }))
  await center.waitFor({ state: 'hidden' })
  const folder = join(fixture, copyName)
  const manifest = JSON.parse(await readFile(join(folder, 'project.chorono.json'), 'utf8'))
  assert.equal(manifest.name, copyName)
  return { folder, data: JSON.parse(await readFile(join(folder, manifest.entry), 'utf8')) }
}

/** Check that the native Game library lives inside the ordinary folder project. */
async function verifyGameFolders(folder) {
  const paths = await readdir(join(folder, 'game'), { withFileTypes: true })
  assert.deepEqual(paths.filter(path => path.isDirectory()).map(path => path.name).sort(), [
    'ai', 'components', 'config', 'core', 'data', 'game-flow', 'game-objects', 'gameplay',
    'input', 'levels', 'physics', 'prefabs', 'scripts', 'settings', 'ui',
  ])
}

/** Check the source provenance captured by the saved history, including the exact atomic dependency step. */
function verifySavedStarter(data) {
  assert.equal(data.editorSession.version, 3)
  const game = data.editorSession.gameWorkspace
  assert.equal(game.present.levels.length, 1)
  const [level] = game.present.levels
  assert.equal(level.id, game.activeLevelId)
  const [definition] = game.present.definitions
  assert.equal(definition.name, libraryDefinition)
  assert.equal(game.present.libraryFolders[`definition/${definition.id}`], 'game/game-objects')
  assert.equal(game.past[0], null)
  assert.equal(game.past[1].levels.length, 1)
  assert.deepEqual(game.past[1].games[0].settings.display, { width: 1080, height: 1920, scaling: 'fit' })
  const [gameSource] = game.present.games
  assert.equal(gameSource.name, gameName)
  assert.equal(gameSource.entryLevelId, level.id)
  assert.equal(gameSource.entryFlow.loadLevel.levelId, level.id)
  assert.equal(gameSource.settings.editorStartupLevelId, undefined)
  assert.deepEqual(gameSource.settings.display, { width: 1920, height: 1080, scaling: 'fit' })
  assert.deepEqual(level.entities.map(entity => entity.name), ['Player', 'Wall', 'Wall', 'Sensor'])
  assert.equal(new Set(level.entities.map(entity => entity.id)).size, 4)
  const [player, wallA, wallB, sensor] = level.entities
  const types = entity => entity.components.map(component => component.type).sort()
  assert.deepEqual(types(player), ['boxCollider2d', 'player2d'])
  assert.deepEqual(types(wallA), ['boxCollider2d'])
  assert.deepEqual(types(wallB), ['boxCollider2d'])
  assert.deepEqual(types(sensor), ['trigger2d'])

  const states = game.past.concat(game.present)
    .map(state => state?.levels.find(item => item.id === level.id)?.entities.find(entity => entity.id === player.id))
  const commandIndex = states.findIndex(entity => entity?.components.some(component => component.type === 'player2d'))
  assert.ok(commandIndex > 0, 'The saved history must include the single dependency edit.')
  const before = { ...states[commandIndex], components: [] }
  assert.deepEqual(before, states[commandIndex - 1], 'One Undo restores the entire prior entity exactly.')
  assert.deepEqual(types(states[commandIndex]), ['boxCollider2d', 'player2d'])
  return game
}

/** Store an older customized wide dock in the independent reopened profile. */
async function seedLegacyGameDock(page) {
  const leaf = id => ({ kind: 'leaf', id: id + '-leaf', panels: [id], activeIndex: 0 })
  const layout = { kind: 'split', id: 'game-main-and-output', direction: 'v', ratio: 0.72, children: [
    { kind: 'split', id: 'game-dock-left', direction: 'h', ratio: 0.23, children: [
      leaf('game-explorer'),
      { kind: 'split', id: 'game-dock-right', direction: 'h', ratio: 0.64,
        children: [leaf('game-viewport'), leaf('game-inspector')] },
    ] },
    { kind: 'leaf', id: 'game-output-leaf', panels: ['game-timeline', 'game-build-output', 'game-console', 'game-asset-details'], activeIndex: 2 },
  ] }
  await page.evaluate(legacy => {
    localStorage.setItem('chorono.gameDockLayout.v1', JSON.stringify(legacy))
    localStorage.setItem('chorono.gameDock.outputAdded.v1', 'true')
  }, layout)
  return layout
}

/** Require the new tab to join the saved lower leaf without changing the workspace split. */
async function verifyMigratedGameDock(page, legacy) {
  const handle = await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('chorono.gameDockLayout.v1') ?? 'null')
    return saved?.children?.[1]?.panels?.includes('game-content-library') && saved
  })
  const layout = await handle.jsonValue()
  const [main, lower] = layout.children
  assert.equal(layout.direction, legacy.direction)
  assert.equal(layout.ratio, legacy.ratio)
  assert.deepEqual(main, legacy.children[0])
  assert.equal(lower.id, legacy.children[1].id)
  assert.deepEqual(lower.panels, [...legacy.children[1].panels, 'game-content-library'])
  assert.equal(lower.panels[lower.activeIndex], 'game-content-library')
}

/** Reopen with no local recovery, then use the ordinary portable save to inspect the reopened in-memory source. */
async function reopenFolder(application, page, folder, expected) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await chooseNativeFolder(application, folder)
  const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
  await center.waitFor({ state: 'hidden' })
  if (await releaseNotes.isVisible()) await releaseNotes.press('Enter')
  const legacy = await seedLegacyGameDock(page)
  const mode = page.getByRole('navigation', { name: 'Editor mode' })
  const gameTab = mode.getByRole('button', { name: 'Game', exact: true })
  await gameTab.click({ trial: true })
  await enter(gameTab)
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await explorer.getByRole('button', { name: 'Player', exact: true }).waitFor()
  assert.equal(await explorer.getByRole('button', { name: 'Wall', exact: true }).count(), 2)
  await verifyMigratedGameDock(page, legacy)
  const reopened = await saveProject(application, page, join(fixture, 'reopened.chorono.json'))
  assert.deepEqual(reopened.editorSession.gameWorkspace, expected)
  await page.screenshot({ path: join(screenshots, 'editor-A-reopened.png') })
}

/** Save through Game Settings and verify that its own fresh command reached the native project. */
async function persistGameSettings(page, folder) {
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  const version = settings.getByRole('textbox', { name: 'Game version', exact: true })
  assert.equal(await version.inputValue(), '1.0.0')
  await version.fill('1.1.0')
  await settings.getByRole('textbox', { name: 'Company', exact: true }).fill('Chorono')
  await settings.getByRole('textbox', { name: 'Build number', exact: true }).fill('12')
  await page.keyboard.press('Tab')
  await settings.screenshot({ path: join(screenshots, 'editor-game-general-settings.png') })
  await enter(settings.getByRole('button', { name: 'Save', exact: true }))
  await settings.waitFor({ state: 'hidden' })
  const manifest = JSON.parse(await readFile(join(folder, 'project.chorono.json'), 'utf8'))
  const saved = JSON.parse(await readFile(join(folder, manifest.entry), 'utf8'))
  const authored = saved.editorSession.gameWorkspace.present.games[0].settings
  assert.equal(authored.version, '1.1.0')
  assert.equal(authored.metadata.company, 'Chorono')
  assert.equal(authored.metadata.buildNumber, 12)
}

/** Import a real image through the library broker and require a decoded card. */
async function exerciseNativeLibraryImport(page, folder) {
  const source = fileURLToPath(new URL('../../../public/desktop/chorono-icon.png', import.meta.url))
  const asset = join(fixture, 'gate-reference.png')
  await writeFile(asset, await readFile(source))
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const library = await verifyContentLibraryDock(workspace)
  await chooseCommand(page, 'Window', 'Hide Content Library')
  await library.waitFor({ state: 'hidden' })
  await workspace.getByRole('tab', { name: 'Content Library', exact: true }).waitFor({ state: 'hidden' })
  await chooseCommand(page, 'Window', 'Show Content Library')
  await library.waitFor()
  assert.equal(await workspace.getByRole('tab', { name: 'Content Library', exact: true }).getAttribute('aria-selected'), 'true')
  const sources = library.getByRole('navigation', { name: 'Content Library sources', exact: true })
  await enter(sources.getByRole('button', { name: 'Levels', exact: true }))
  const actions = library.getByRole('group', { name: 'Content Library actions', exact: true })
  assert.equal(await actions.getByRole('button', { name: 'Import', exact: true }).isEnabled(), true)
  await actions.locator('input[type="file"]').setInputFiles(asset)
  const card = library.getByRole('list', { name: 'Folder contents', exact: true })
    .getByRole('button', { name: /^gate-reference\.png/ })
  await card.scrollIntoViewIfNeeded()
  const image = card.locator('img')
  await image.waitFor()
  await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await image.elementHandle())
  assert.deepEqual(await readFile(join(folder, 'game', 'levels', 'gate-reference.png')), await readFile(asset))
  await page.screenshot({ path: join(screenshots, 'editor-A-content-library.png') })
}

/** Create production sources from Game and use their cards to reopen them. */
async function exerciseProductionLibrary(page) {
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  const game = modes.getByRole('button', { name: 'Game', exact: true })
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const folders = library.getByRole('navigation', { name: 'Content Library sources' })
  const cards = library.getByRole('list', { name: 'Folder contents' })
  const chooseProduction = async name => {
    await library.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Production assets', exact: true }).click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  const inMode = name => modes.locator('button[aria-pressed="true"]').filter({ hasText: name }).waitFor()
  for (const [kind, mode] of [['2D', '2D Graphics'], ['3D', '3D Modeling']]) {
    await folders.getByRole('button', { name: kind === '2D' ? 'Assets' : 'GameObjects', exact: true }).click()
    await chooseProduction(`${kind} Scene`)
    const dialog = page.getByRole('dialog', { name: `New ${kind} scene`, exact: true })
    const title = `Library ${kind} proof`
    await dialog.getByRole('textbox', { name: 'Scene name', exact: true }).fill(title)
    await dialog.getByRole('button', { name: 'Create scene', exact: true }).click()
    await inMode(mode)
    if (kind === '3D') await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await game.click()
    if (kind === '2D') await library.getByRole('searchbox', { name: 'Search library assets' }).fill(title)
    const card = cards.getByRole('button', { name: new RegExp(`^${title}`) })
    await card.dblclick()
    await inMode(mode)
    if (kind === '3D') await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
    await game.click()
    if (kind === '2D') {
      await card.click()
      const sourceKey = await card.getAttribute('data-library-item')
      await library.getByRole('button', { name: 'Import to Game', exact: true }).click()
      await library.getByRole('navigation', { name: 'Content Library location' })
        .getByRole('button', { name: 'GameObjects', exact: true }).waitFor()
      assert.equal(await card.getAttribute('data-library-item'), sourceKey)
      await library.getByRole('button', { name: 'Place in level', exact: true }).waitFor()
    }
  }

  const fixtureImage = fileURLToPath(new URL('../../../public/desktop/chorono-icon.png', import.meta.url))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseProduction('Image…')])
  await picker.setFiles(fixtureImage)
  const image = cards.getByRole('button', { name: /^chorono-icon\.png Image/ })
  await image.and(cards.locator('[aria-pressed="true"]')).waitFor()
  await page.screenshot({ path: join(screenshots, 'editor-library-image-card.png') })
  await image.dblclick()
  const editor = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  await editor.waitFor()
  assert.equal(await editor.getByRole('textbox', { name: 'Image document name' }).inputValue(), 'chorono-icon.png')
  await page.screenshot({ path: join(screenshots, 'editor-library-image-texture.png') })
  await editor.getByRole('button', { name: 'Kütüphaneye dön', exact: true }).click()
  const discard = page.getByRole('alertdialog', { name: 'Unsaved image draft' })
  if (await discard.isVisible()) await discard.getByRole('button', { name: /^Discard/ }).click()
  await game.click()
  await image.press('Enter')
  await editor.waitFor()
  await editor.getByRole('button', { name: 'Kütüphaneye dön', exact: true }).click()
  if (await discard.isVisible()) await discard.getByRole('button', { name: /^Discard/ }).click()
  await game.click()
}

/** Make and edit a real Modeling part through normal controls. Verify the
 * spatial pixels and portable Actor records before and after Apply & return. */
async function exerciseLinkedModel(application, page) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.click())
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  const window = await application.browserWindow(page)
  await window.evaluate(window => window.setContentSize(1400, 880))
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const gameMode = modes.getByRole('button', { name: 'Game', exact: true })
  await gameMode.click()
  await runGameSetup(page, 'Linked model acceptance', { landscapeProfile: true })
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  await library.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Production assets', exact: true }).click()
  await page.getByRole('menuitem', { name: '3D Scene', exact: true }).click()
  const newModel = page.getByRole('dialog', { name: 'New 3D scene', exact: true })
  await newModel.getByRole('textbox', { name: 'Scene name' }).fill('Model source workshop')
  await newModel.getByRole('button', { name: 'Create scene', exact: true }).click()
  const modeling = page.getByRole('region', { name: '3D viewport 1', exact: true })
  await modeling.getByRole('button', { name: 'Add 3D object', exact: true }).click()
  await page.getByRole('button', { name: /^Add Box;/ }).press('Enter')
  await finishNumericPrimitive(page)
  await page.getByRole('treeitem', { name: 'Box', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()

  await gameMode.click()
  const sources = library.getByRole('navigation', { name: 'Content Library sources' })
  const cards = library.getByRole('list', { name: 'Folder contents' })
  await sources.getByRole('button', { name: '3D Modeling', exact: true }).click()
  await cards.getByRole('button', { name: /^Model source workshop Folder/ }).click()
  const card = cards.getByRole('button', { name: /^Box 3D model/ })
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  await viewport.getByRole('button', { name: '3D Scene', exact: true }).click()
  const canvas = viewport.locator('canvas[data-game-spatial-ready="true"]')
  const box = await canvas.boundingBox()
  assert.ok(box.width > 250 && box.height > 180)
  await card.dragTo(canvas, { targetPosition: { x: box.width * 0.32, y: box.height * 0.45 } })
  const dropX = Number(await inspector.getByRole('textbox', { name: 'X', exact: true }).inputValue())
  assert.ok(dropX > 0 && dropX < 460, `Expected a drop on the left side, got X=${dropX}`)
  await explorer.getByRole('button', { name: 'Undo', exact: true }).click()
  await explorer.getByRole('button', { name: 'Box', exact: true }).waitFor({ state: 'hidden' })
  await explorer.getByRole('button', { name: 'Redo', exact: true }).click()
  await explorer.getByRole('button', { name: 'Box', exact: true }).click()
  const setup = async (name, x, width, priority) => {
    await editInspectorField(inspector, 'Object name', name)
    await editInspectorField(inspector, 'X', x)
    await editInspectorField(inspector, 'Y', 320)
    await inspector.getByRole('button', { name: 'Edit Collision', exact: true }).click()
    const collision = page.getByRole('dialog', { name: 'Collision Editor', exact: true })
    await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('boxCollider2d')
    await editInspectorField(collision, 'Width', width)
    await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('trigger2d')
    await editInspectorField(collision, 'Priority', priority)
    await collision.getByRole('button', { name: 'Apply', exact: true }).click()
    await collision.waitFor({ state: 'hidden' })
  }
  await setup('Linked model left', 270, 72, 3)
  await card.click()
  await library.getByRole('button', { name: 'Place as 3D Actor', exact: true }).click()
  await setup('Linked model right', 690, 88, 8)
  await viewport.getByRole('button', { name: 'Frame 3D level', exact: true }).click()
  // Count the lit blue-gray model faces against the dark backdrop. Alpha
  // excludes transparent boxed pixels in Game Preview.
  const litPixels = element => {
    const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 100 && pixels[i + 1] > 110 && pixels[i + 2] > 125 && pixels[i + 3] > 220) count++
    }
    return count
  }
  await page.waitForFunction(litPixels, await canvas.elementHandle())
  const beforePixels = await canvas.evaluate(litPixels)
  const before = await saveProject(application, page, join(fixture, 'models-before.chorono.json'))
  await inspector.getByRole('button', { name: 'Open in 3D Modeling', exact: true }).click()
  const width = page.getByRole('textbox', { name: /^Width \(X\)/ })
  const previousWidth = Number(await width.inputValue())
  assert.ok(previousWidth > 0)
  await width.fill(String(previousWidth * 2))
  await width.press('Enter')
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()

  await viewport.getByRole('button', { name: '3D Scene', exact: true }).and(page.locator('[aria-pressed=true]')).waitFor()
  await inspector.getByRole('textbox', { name: 'Object name', exact: true }).waitFor()
  assert.equal(await inspector.getByRole('textbox', { name: 'Object name', exact: true }).inputValue(), 'Linked model right')
  await page.waitForFunction(litPixels, await canvas.elementHandle())
  const afterPixels = await canvas.evaluate(litPixels)
  assert.ok(afterPixels > beforePixels * 1.15, `Expected more model face pixels after editing. Before: ${beforePixels}, after: ${afterPixels}`)
  const file = join(fixture, 'models-after.chorono.json')
  const after = await saveProject(application, page, file)
  const actors = source => source.editorSession.gameWorkspace.present.levels[0].entities
  assert.equal(actors(after).length, 2)
  assert.deepEqual(actors(after).map(actor => [actor.transform.x, actor.transform.y]), [[270, 320], [690, 320]])
  assert.deepEqual(actors(after), actors(before), 'Model edits preserve both Actor poses, Box and Trigger settings.')
  const [left, right] = actors(after).map(actor => actor.components.find(component => component.model))
  assert.deepEqual(left.model, right.model)
  assert.equal(left.compositionId, right.compositionId)
  const [source] = after.projectModelScenes
  assert.equal(source.id, left.model.sceneId)
  assert.equal(source.model3d.modeling.objects[0].id, left.model.part.id)
  assert.ok(source.model3d.modeling.objects[0].geometry.width > before.projectModelScenes[0].model3d.modeling.objects[0].geometry.width)
  await page.screenshot({ path: join(screenshots, 'editor-linked-3d-model.png') })

  await viewport.getByRole('button', { name: 'Play', exact: true }).click()
  await viewport.getByText('Running instance', { exact: true }).waitFor()
  const playActor = (id) => viewport.locator(`[data-game-actor="${id}"] canvas`)
  for (const actor of actors(after)) {
    await page.waitForFunction(litPixels, await playActor(actor.id).elementHandle())
  }
  await viewport.getByRole('button', { name: 'Stop', exact: true }).click()
  const files = await exportWebLevel(application, page, join(fixture, 'linked-model.chorono-game.zip'))
  const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
  const shared = content.visuals.filter(visual => visual.id === left.compositionId)
  assert.equal(shared.length, 1)
  assert.deepEqual(shared[0].scene.layers[0].model3d.modeling.objects[0].geometry, source.model3d.modeling.objects[0].geometry)

  const picker = page.waitForEvent('filechooser')
  await chooseCommand(page, 'File', 'Open Scene JSON…')
  await (await picker).setFiles(file)
  await page.getByText('Loaded scene from models-after.chorono.json', { exact: true }).waitFor()
  await gameMode.click()
  await explorer.getByRole('button', { name: 'Linked model left', exact: true }).click()
  await inspector.getByRole('button', { name: 'Open in 3D Modeling', exact: true }).waitFor()
  console.log(`Packaged 3D Scene: GPU coverage ${beforePixels} → ${afterPixels}, shared editable source, two Actor records and portable reopen verified.`)
  return { files, litPixels }
}

/** Exercise both file decoders and the missing-link repair in the packaged
 * editor. Inspect actual pixels and saved source independently of UI state. */
async function exerciseReimportAndRelink(application, page) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.click())
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  const window = await application.browserWindow(page)
  await window.evaluate(window => window.setContentSize(1400, 880))
  const modes = page.getByRole('navigation', { name: 'Editor mode' })
  const game = modes.getByRole('button', { name: 'Game', exact: true })
  await game.click()
  await runGameSetup(page, 'Source repair acceptance', { landscapeProfile: true })
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const folders = library.getByRole('navigation', { name: 'Content Library sources' })
  const cards = library.getByRole('list', { name: 'Folder contents' })
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const textureFile = async (name, color) => {
    const data = await page.evaluate(color => {
      const canvas = document.createElement('canvas')
      canvas.width = 40; canvas.height = 32
      const context = canvas.getContext('2d')
      context.fillStyle = color; context.fillRect(0, 0, 40, 32)
      return canvas.toDataURL().split(',')[1]
    }, color)
    const file = join(fixture, name)
    await writeFile(file, Buffer.from(data, 'base64'))
    return file
  }
  const red = await textureFile('Original gate.png', '#dc3924')
  const blue = await textureFile('Refreshed gate.png', '#2357db')
  const green = await textureFile('Replacement gate.png', '#28b557')
  const bad = join(fixture, 'Invalid gate.png')
  await writeFile(bad, 'invalid raster fixture')
  const importImage = async file => {
    await library.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Production assets', exact: true }).click()
    const [picker] = await Promise.all([page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Image…', exact: true }).click()])
    await picker.setFiles(file)
  }
  const reimport = async file => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'),
      library.getByRole('button', { name: 'Reimport…', exact: true }).click()])
    await picker.setFiles(file)
  }
  const setup = async (name, x, priority) => {
    await editInspectorField(inspector, 'Object name', name)
    await editInspectorField(inspector, 'X', x)
    await editInspectorField(inspector, 'Y', 320)
    await inspector.getByRole('button', { name: 'Edit Collision', exact: true }).click()
    const collision = page.getByRole('dialog', { name: 'Collision Editor', exact: true })
    await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('boxCollider2d')
    await editInspectorField(collision, 'Width', 60 + priority)
    await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('trigger2d')
    await editInspectorField(collision, 'Priority', priority)
    await collision.getByRole('button', { name: 'Apply', exact: true }).click()
    await collision.waitFor({ state: 'hidden' })
  }
  const spriteCanvas = name => viewport.locator('[data-game-actor]').filter({
    has: page.getByRole('button', { name: `Select ${name}`, exact: true }),
  }).locator('canvas')
  const checkSprites = async rgb => {
    for (const name of ['Left sprite', 'Right sprite']) {
      await page.waitForFunction(({ canvas, rgb }) => {
        const pixels = canvas.getContext('2d').getImageData(20, 16, 1, 1).data
        return pixels[3] === 255 && rgb.every((value, channel) => pixels[channel] === value)
      }, { canvas: await spriteCanvas(name).elementHandle(), rgb })
    }
  }
  const actors = source => source.editorSession.gameWorkspace.present.levels[0].entities
  await importImage(red)
  const original = cards.getByRole('button', { name: /^Original gate\.png Image/ })
  await original.click()
  for (const [name, x, priority] of [['Left sprite', 270, 2], ['Right sprite', 690, 8]]) {
    await library.getByRole('button', { name: 'Use as Sprite', exact: true }).click()
    await setup(name, x, priority)
  }
  const before = await saveProject(application, page, join(fixture, 'reimport-before.chorono.json'))
  const assetId = actors(before)[0].components.find(component => component.sprite).sprite.assetId
  await checkSprites([220, 57, 36])
  await reimport(blue)
  await checkSprites([35, 87, 219])
  await reimport(bad)
  await page.getByText('Import failed: Invalid gate.png', { exact: true }).waitFor()
  await checkSprites([35, 87, 219])
  await importImage(green)
  await cards.getByRole('button', { name: /^Replacement gate\.png Image/ }).waitFor()
  const refreshed = await saveProject(application, page, join(fixture, 'reimport-refreshed.chorono.json'))
  assert.deepEqual(actors(refreshed), actors(before))
  assert.notEqual(refreshed.assets.find(item => item.id === assetId).url, before.assets.find(item => item.id === assetId).url)
  const replacementId = refreshed.assets.find(item => item.name === 'Replacement gate.png').id
  const brokenFile = join(fixture, 'reimport-missing.chorono.json')
  const broken = { ...refreshed, assets: refreshed.assets.filter(item => item.id !== assetId), editorSession: {
    ...refreshed.editorSession, media: undefined, history: { version: 1, nodes: [], past: [], future: [], droppedSteps: 0 },
  } }
  await writeFile(brokenFile, JSON.stringify(broken))
  const picker = page.waitForEvent('filechooser')
  await chooseCommand(page, 'File', 'Open Scene JSON…')
  await (await picker).setFiles(brokenFile)
  await page.getByText('Loaded scene from reimport-missing.chorono.json', { exact: true }).waitFor()
  await game.click()
  await folders.getByRole('button', { name: 'Missing Sources', exact: true }).click()
  await cards.getByRole('button', { name: /^Left sprite Missing source/ }).click()
  await library.getByRole('button', { name: 'Relink…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Relink source', exact: true })
  await dialog.getByText(/2 linked Actors/).waitFor()
  await dialog.getByLabel('Replacement source').selectOption({ label: 'Replacement gate.png' })
  await page.screenshot({ path: join(screenshots, 'editor-relink-source.png') })
  await dialog.getByRole('button', { name: 'Relink', exact: true }).click()
  await checkSprites([40, 181, 87])
  await explorer.getByRole('button', { name: 'Undo', exact: true }).click()
  await folders.getByRole('button', { name: 'Missing Sources', exact: true }).waitFor()
  await explorer.getByRole('button', { name: 'Redo', exact: true }).click()
  await checkSprites([40, 181, 87])
  const repaired = await saveProject(application, page, join(fixture, 'reimport-repaired.chorono.json'))
  assert.deepEqual(actors(repaired), actors(before).map(actor => ({ ...actor, components: actor.components.map(component =>
    component.sprite ? { ...component, sprite: { ...component.sprite, assetId: replacementId } } : component) })))
  console.log('Texture Reimport, invalid file rejection, missing source Relink, Undo/Redo and exact Actor records verified.')

  const modelFile = async (name, color) => {
    const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0])
    const bytes = Buffer.from(positions.buffer)
    const file = join(fixture, name)
    await writeFile(file, JSON.stringify({
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Gate panel', mesh: 0 }],
      buffers: [{ uri: 'data:application/octet-stream;base64,' + bytes.toString('base64'), byteLength: bytes.length }],
      bufferViews: [{ buffer: 0, byteLength: bytes.length }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] }],
      materials: [{ doubleSided: true, pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: 0.75 } }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    }))
    return file
  }
  const redModel = await modelFile('Gate panel.gltf', [0.9, 0.02, 0.02, 1])
  const greenModel = await modelFile('Refreshed panel.gltf', [0.02, 0.85, 0.02, 1])
  await modes.getByRole('button', { name: '3D Modeling', exact: true }).click()
  const [modelPicker] = await Promise.all([page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open GLB / glTF', exact: true }).click()])
  await modelPicker.setFiles(redModel)
  await page.getByRole('button', { name: 'Apply & return', exact: true }).click()
  await game.click()
  await folders.getByRole('button', { name: '3D Modeling', exact: true }).click()
  await cards.getByRole('button', { name: /^Gate panel Folder/ }).click()
  await cards.getByRole('button', { name: /^Gate panel 3D scene/ }).click()
  await library.getByRole('button', { name: 'Place as 3D Actor', exact: true }).click()
  await setup('Model Actor', 480, 5)
  const canvas = viewport.locator('canvas[data-game-spatial-ready="true"]')
  const countModelPixels = ({ canvas, channel }) => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + channel] > 100 && data[i + channel] > data[i + 1 - channel] * 1.4 && data[i + channel] > data[i + 2] * 1.4) count++
    }
    return count > 80
  }
  await page.waitForFunction(countModelPixels, { canvas: await canvas.elementHandle(), channel: 0 })
  const modelBefore = await saveProject(application, page, join(fixture, 'model-reimport-before.chorono.json'))
  await reimport(greenModel)
  await page.waitForFunction(countModelPixels, { canvas: await canvas.elementHandle(), channel: 1 })
  const modelAfter = await saveProject(application, page, join(fixture, 'model-reimport-after.chorono.json'))
  assert.deepEqual(actors(modelAfter), actors(modelBefore))
  const owner = modelAfter.projectModelScenes.find(scene => scene.name === 'Gate panel')
  assert.equal(owner.model3d.assetId, modelBefore.projectModelScenes.find(scene => scene.id === owner.id).model3d.assetId)
  assert.notEqual(modelAfter.assets.find(asset => asset.id === owner.model3d.assetId).url,
    modelBefore.assets.find(asset => asset.id === owner.model3d.assetId).url)
  await page.screenshot({ path: join(screenshots, 'editor-reimport-model.png') })
  console.log('Model GLTF file Reimport updated GPU pixels and preserved the asset ID and Actor records.')
  const substitute = { ...owner, id: 'restored_model', name: 'Restored panel' }
  const missingModelFile = join(fixture, 'missing-model.chorono.json')
  await writeFile(missingModelFile, JSON.stringify({ ...modelAfter, projectModelScenes: [substitute], editorSession: {
    ...modelAfter.editorSession, media: undefined, history: { version: 1, nodes: [], past: [], future: [], droppedSteps: 0 },
  } }))
  const modelRepairPicker = page.waitForEvent('filechooser')
  await chooseCommand(page, 'File', 'Open Scene JSON…')
  await (await modelRepairPicker).setFiles(missingModelFile)
  await page.getByText('Loaded scene from missing-model.chorono.json', { exact: true }).waitFor()
  await game.click()
  await folders.getByRole('button', { name: 'Missing Sources', exact: true }).click()
  await cards.getByRole('button', { name: /^Model Actor Missing source/ }).click()
  await library.getByRole('button', { name: 'Relink…', exact: true }).click()
  await dialog.getByLabel('Replacement source').selectOption({ label: substitute.name })
  await dialog.getByRole('button', { name: 'Relink', exact: true }).click()
  await viewport.getByRole('button', { name: '3D Scene', exact: true }).click()
  await page.waitForFunction(countModelPixels, { canvas: await canvas.elementHandle(), channel: 1 })
  const modelRepaired = await saveProject(application, page, join(fixture, 'model-relinked.chorono.json'))
  assert.deepEqual(actors(modelRepaired), actors(modelAfter).map(actor => ({ ...actor, components: actor.components.map(component =>
    component.model ? { ...component, model: { ...component.model, sceneId: substitute.id } } : component) })))
  console.log('Missing 3D source Relink restored the model with the original Actor pose, collider and trigger.')
}

/** Place one source twice, publish a real Texture Edit brush change and
 * compare both raster revisions and persisted Actor records. */
async function exerciseLinkedSprites(application, page) {
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const viewport = page.getByRole('group', { name: 'Game input viewport' })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const card = library.getByRole('button', { name: /^chorono-icon\.png Image/ })
  await card.click()
  await library.getByRole('button', { name: 'Use as Sprite', exact: true }).click()
  const setup = async (name, x, width, priority) => {
    await showGamePanel(page, 'Game Inspector', inspector)
    await editInspectorField(inspector, 'Object name', name)
    await editInspectorField(inspector, 'X', x)
    await editInspectorField(inspector, 'Y', 400)
    await inspector.getByRole('button', { name: 'Edit Collision', exact: true }).click()
    const editor = page.getByRole('dialog', { name: 'Collision Editor', exact: true })
    await editor.getByRole('combobox', { name: 'Add Shape' }).selectOption('boxCollider2d')
    await editInspectorField(editor, 'Width', width)
    await editor.getByRole('combobox', { name: 'Add Shape' }).selectOption('trigger2d')
    await editInspectorField(editor, 'Priority', priority)
    await editor.getByRole('button', { name: 'Apply', exact: true }).click()
    await editor.waitFor({ state: 'hidden' })
  }
  await setup('Texture Sprite A', 210, 62, 3)
  await card.dragTo(viewport.getByRole('button', { name: 'Select Player', exact: true }))
  await setup('Texture Sprite B', 740, 75, 9)

  const actorCanvas = name => viewport.locator('[data-game-actor]').filter({
    has: page.getByRole('button', { name: `Select ${name}`, exact: true }),
  }).locator('canvas')
  const sample = async name => {
    const target = actorCanvas(name)
    await page.waitForFunction(canvas => canvas.getContext('2d').getImageData(48, 48, 1, 1).data[3] === 255, await target.elementHandle())
    return target.evaluate(canvas => Array.from(canvas.getContext('2d').getImageData(48, 48, 1, 1).data))
  }
  const beforeColor = await sample('Texture Sprite A')
  assert.deepEqual(await sample('Texture Sprite B'), beforeColor)
  const before = await saveProject(application, page, join(fixture, 'sprites-before.chorono.json'))
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  await inspector.getByRole('button', { name: 'Open in Texture Edit', exact: true }).click()
  const texture = page.getByRole('region', { name: 'Texture Mode editor', exact: true })
  const painting = texture.locator('canvas[aria-label="Image painting canvas"]')
  await painting.click()
  await texture.getByRole('button', { name: 'Update linked texture', exact: true }).click()
  await texture.waitFor({ state: 'hidden' })
  await modes.getByRole('button', { name: 'Game', exact: true }).click()
  const afterColor = await sample('Texture Sprite A')
  assert.notDeepEqual(afterColor, beforeColor, 'The brush change reaches the first sprite.')
  assert.deepEqual(await sample('Texture Sprite B'), afterColor, 'The same updated pixels reach the second sprite.')
  const after = await saveProject(application, page, join(fixture, 'sprites-after.chorono.json'))
  const actors = data => data.editorSession.gameWorkspace.present.levels[0].entities.filter(actor => actor.name.startsWith('Texture Sprite '))
  assert.equal(actors(after).length, 2)
  assert.deepEqual(actors(after), actors(before), 'Texture editing preserves Actor IDs, poses, Box and Trigger data.')
  const [spriteA, spriteB] = actors(after).map(actor => actor.components.find(component => component.sprite))
  assert.equal(spriteA.compositionId, spriteB.compositionId)
  assert.equal(spriteA.sprite.assetId, spriteB.sprite.assetId)
  assert.notEqual(after.assets.find(asset => asset.id === spriteA.sprite.assetId).url,
    before.assets.find(asset => asset.id === spriteA.sprite.assetId).url)
  await page.screenshot({ path: join(screenshots, 'editor-linked-sprite-texture.png') })
  return { pixels: afterColor, compositionId: spriteA.compositionId }
}

/** Import one nested source, drag a reusable Actor and fit its instance Box. */
async function exerciseMotionLayer(application, page) {
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const folders = library.getByRole('navigation', { name: 'Content Library sources' })
  await folders.getByRole('button', { name: '2D Motion', exact: true }).click()
  await library.getByRole('list', { name: 'Folder contents' }).getByRole('button', { name: /^chorono-demo Folder/ }).click()
  await library.getByRole('button', { name: /^Chorono mark 2D Motion layer/ }).click()
  await library.getByRole('button', { name: 'Import to Game', exact: true }).click()
  const card = library.getByRole('button', { name: /^Chorono mark Object definition/ })
  const viewport = page.getByRole('group', { name: 'Game input viewport' })
  await card.dragTo(viewport.getByRole('button', { name: 'Select Player', exact: true }))
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await showGamePanel(page, 'Game Inspector', inspector)
  await editInspectorField(inspector, 'X', 160)
  await editInspectorField(inspector, 'Y', 160)
  await inspector.getByRole('button', { name: 'Open 2D Source', exact: true }).waitFor()
  const canvas = viewport.locator('canvas[data-game-source-layer="demo_mark"]')
  await page.waitForFunction(element => {
    const ctx = element.getContext('2d')
    const [r, g, b, a] = ctx.getImageData(58, 49, 1, 1).data
    return r === 67 && g === 95 && b === 213 && a === 255 && ctx.getImageData(540, 145, 1, 1).data[3] === 0
  }, await canvas.elementHandle())
  await inspector.getByRole('button', { name: 'Edit Collision', exact: true }).click()
  const collision = page.getByRole('dialog', { name: 'Collision Editor', exact: true })
  await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('boxCollider2d')
  await collision.getByRole('button', { name: 'Fit to Bounds', exact: true }).click()
  await collision.getByText('2D Motion layer · 28 × 28 design units', { exact: true }).waitFor()
  assert.equal(await collision.locator('foreignObject').getAttribute('width'), '28')
  await collision.getByRole('button', { name: 'Use Fit', exact: true }).click()
  await collision.getByRole('combobox', { name: 'Add Shape' }).selectOption('trigger2d')
  await editInspectorField(collision, 'Priority', 7)
  await page.screenshot({ path: join(screenshots, 'editor-motion-layer-collision.png') })
  await collision.getByRole('button', { name: 'Apply', exact: true }).click()
  await collision.waitFor({ state: 'hidden' })
  const files = await exportWebLevel(application, page, join(fixture, 'motion-layer.chorono-game.zip'))
  const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
  const placed = content.project.levels[0].entities.find(entity => entity.name === 'Chorono mark')
  const definition = content.project.definitions.find(item => item.id === placed.definitionId)
  assert.equal(definition.components[0].sourceLayerId, 'demo_mark')
  assert.ok(placed.components.some(component => component.type === 'boxCollider2d' && component.width === 28 && component.height === 28))
  assert.ok(placed.components.some(component => component.type === 'trigger2d' && component.priority === 7))
  return files
}

/** Drag an actual Project composition after leaving the 2D gallery, then
 * open its linked source and undo the placement back in Game. */
async function exerciseCompositionSource(page) {
  const mode = page.getByRole('navigation', { name: 'Editor mode' })
  const graphics = mode.getByRole('button', { name: '2D Graphics', exact: true })
  const game = mode.getByRole('button', { name: 'Game', exact: true })
  await enter(graphics)
  await chooseCommand(page, 'File', 'Viewports')
  await enter(game)
  await chooseCommand(page, 'Window', 'Show Project')
  const project = page.getByRole('region', { name: 'Project tree', exact: true })
  const gameRoot = project.getByRole('button', { name: 'Game', exact: true })
  if (await gameRoot.getAttribute('aria-expanded') !== 'true') await enter(gameRoot)
  const levels = project.getByRole('button', { name: 'Levels', exact: true })
  if (await levels.getAttribute('aria-expanded') !== 'true') await enter(levels)
  await project.getByRole('button', { name: 'Level 1', exact: true }).waitFor()
  const objects = project.getByRole('button', { name: 'GameObjects', exact: true })
  if (await objects.getAttribute('aria-expanded') !== 'true') await enter(objects)
  await project.getByRole('button', { name: libraryDefinition, exact: true }).waitFor()
  const composition = project.locator('[data-project-2d-scene]').first()
  await composition.waitFor()
  assert.equal(await composition.getAttribute('draggable'), 'true')
  const viewport = page.getByRole('group', { name: 'Game input viewport' })
  await composition.dragTo(viewport.getByRole('button', { name: 'Select Player', exact: true }))
  await enter(project.getByRole('button', { name: 'Hide Project panel', exact: true }))
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await showGamePanel(page, 'Game Inspector', inspector)
  await selectComponent(inspector, '2D visual')
  await enter(inspector.getByRole('button', { name: 'Open composition', exact: true }))
  assert.equal(await graphics.getAttribute('aria-pressed'), 'true')
  await enter(game)
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await showGamePanel(page, 'Game Explorer', explorer)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
}

/** Prove the saved editor start and runtime route in a two-level native project. */
async function exerciseStartupAndFlow(application, page) {
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const first = explorer.getByRole('button', { name: 'Level 1', exact: true })
  await enter(explorer.getByRole('button', { name: 'Create level', exact: true }))
  const create = page.getByRole('dialog', { name: 'New level', exact: true })
  await create.getByRole('textbox', { name: 'Level name', exact: true }).fill('Editor Start')
  await enter(create.getByRole('button', { name: 'Create level', exact: true }))
  const second = explorer.getByRole('button', { name: 'Editor Start', exact: true })
  await viewport.getByText('Editor Start', { exact: true }).waitFor()
  const capture = filename => saveProject(application, page, join(fixture, filename))
  const before = (await capture('before-startup.chorono.json')).editorSession.gameWorkspace

  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(settings.getByRole('button', { name: 'Startup & Flow', exact: true }))
  await settings.getByRole('combobox', { name: 'Editor startup level', exact: true }).selectOption({ label: 'Editor Start' })
  const entry = settings.getByRole('combobox', { name: 'Runtime entry level', exact: true })
  assert.equal(await entry.inputValue(), before.present.levels[0].id)
  await enter(settings.getByRole('button', { name: 'Open Flow', exact: true }))
  await settings.getByRole('list', { name: 'EntryFlow steps', exact: true }).getByText('Load Level', { exact: true }).waitFor()
  await enter(settings.getByRole('button', { name: 'Apply', exact: true }))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await settings.screenshot({ path: join(screenshots, 'editor-game-startup-flow.png') })
  const playFlow = settings.getByRole('button', { name: 'Play Flow', exact: true })
  await playFlow.scrollIntoViewIfNeeded()
  await settings.screenshot({ path: join(screenshots, 'editor-game-entry-flow.png') })
  await enter(playFlow)
  await settings.waitFor({ state: 'hidden' })
  const status = viewport.getByLabel('Game preview status')
  const transport = viewport.getByRole('group', { name: 'Game preview controls' })
  await status.getByText('Running instance', { exact: true }).waitFor()
  await viewport.getByText('Level 1', { exact: true }).waitFor()
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await viewport.getByText('Editor Start', { exact: true }).waitFor()
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  await enter(transport.getByRole('button', { name: 'Play', exact: true }))
  await status.getByText('Running instance', { exact: true }).waitFor()
  await viewport.getByText('Editor Start', { exact: true }).waitFor()
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  const after = (await capture('after-startup.chorono.json')).editorSession.gameWorkspace
  const [game] = after.present.games
  assert.equal(after.editorStartupLevels[game.id], after.present.levels[1].id)
  assert.deepEqual(after.present, before.present, 'Editor startup must not modify the game source.')
  assert.deepEqual(after.past, before.past)
  assert.deepEqual(after.future, before.future)
  await enter(first)
}

/** A separate broker advances a temporary folder while the open editor keeps
 * its own draft. Verify the visible conflict and both recovery entry points. */
async function exerciseSaveConflict(application, page, folder) {
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(explorer.getByRole('button', { name: 'Player', exact: true }))
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await showGamePanel(page, 'Game Inspector', inspector)
  const objectName = inspector.getByRole('textbox', { name: 'Object name', exact: true })
  await objectName.fill('Player draft')
  await objectName.press('Enter')
  const otherProfile = await mkdtemp(join(fixture, 'outside-editor-'))
  const outside = new ProjectStore(otherProfile, fixture)
  const reopened = await outside.openFolder(folder)
  outside.activate(reopened.project.key)
  const winner = JSON.parse(reopened.scene)
  winner.editorSession.gameWorkspace.present.levels[0].name = 'Disk winner'
  const winnerText = JSON.stringify(winner)
  assert.equal((await outside.save(reopened.project.key, winnerText, reopened.diskRevision, false)).ok, true)

  await page.keyboard.press('Meta+s')
  await page.getByRole('alert').filter({ hasText: 'The project changed on disk.' }).waitFor()
  await showGamePanel(page, 'Game Explorer', explorer)
  await explorer.getByRole('button', { name: 'Player draft', exact: true }).waitFor()
  await setWorkArea(application, page)
  const actions = page.getByRole('group', { name: 'Project save conflict' })
  assert.ok(await actions.evaluate(group => group.getBoundingClientRect().right <= innerWidth), 'Conflict actions must fit at 200% zoom.')
  const dismissed = page.waitForEvent('dialog').then(async dialog => {
    assert.match(dialog.message(), /Replace the current workspace/)
    await dialog.dismiss()
  })
  await enter(actions.getByRole('button', { name: 'Reload Project from Disk…' }))
  await dismissed
  await explorer.getByRole('button', { name: 'Player draft', exact: true }).waitFor()

  const copy = await saveFolder(application, page, 'Conflict Draft', actions.getByRole('button', { name: 'Save as Folder Project…' }))
  const [copiedLevel] = copy.data.editorSession.gameWorkspace.present.levels
  assert.equal(copiedLevel.name, 'Level 1')
  assert.equal(copiedLevel.entities[0].name, 'Player draft')
  assert.equal((await outside.openFolder(folder)).scene, winnerText)
  await actions.waitFor({ state: 'hidden' })
}

/** Edit the saved camera separately from the world marker, then inspect both Scene and Preview. */
async function exerciseG1Camera(page, directory) {
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = page.getByRole('group', { name: 'Game input viewport' })
  const views = page.getByRole('group', { name: 'Game viewport views' })
  const frame = viewport.locator('[data-game-camera-frame]')
  const setValue = async (label, value) => {
    const input = inspector.getByRole('textbox', { name: label, exact: true })
    await input.fill(String(value))
    await input.press('Enter')
  }
  await enter(viewport.getByRole('button', { name: 'Select Game Camera', exact: true }))
  const cameraHeight = inspector.getByRole('textbox', { name: 'Camera view height', exact: true })
  const defaultHeight = await cameraHeight.inputValue()
  await setValue('Camera center X', 640)
  await setValue('Camera center Y', 260)
  await setValue('Camera view height', 300)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  await page.waitForFunction(({ input, value }) => input.value === value, {
    input: await cameraHeight.elementHandle(), value: defaultHeight,
  })
  await enter(explorer.getByRole('button', { name: 'Redo', exact: true }))
  await page.waitForFunction(input => input.value === '300', await cameraHeight.elementHandle())
  await page.waitForFunction(guide => guide.style.width === '168.75px' && guide.style.height === '300px', await frame.elementHandle())
  await page.screenshot({ path: join(directory, 'editor-camera-inspector.png') })

  await enter(explorer.getByRole('button', { name: 'Add wall', exact: true }))
  await setValue('Object name', 'Off-frame marker')
  await setValue('X', 160)
  await setValue('Y', 270)
  const outside = viewport.getByRole('button', { name: 'Select Off-frame marker', exact: true })
  await outside.waitFor()
  const [marker, guide] = await Promise.all([outside.boundingBox(), frame.boundingBox()])
  assert.ok(marker && guide && marker.x + marker.width < guide.x, 'The editable marker must be outside the game frame.')
  await outside.click()
  assert.equal(await inspector.getByRole('textbox', { name: 'Object name', exact: true }).inputValue(), 'Off-frame marker')
  await page.screenshot({ path: join(directory, 'editor-scene.png') })

  await enter(views.getByRole('button', { name: 'Game Preview', exact: true }))
  await frame.waitFor({ state: 'detached' })
  await outside.waitFor({ state: 'detached' })
  const stage = viewport.locator('[data-panning]')
  const renderedMarker = stage.locator('[data-player="false"]').nth(1).locator('[aria-hidden="true"]').first()
  const [screen, projectedMarker] = await Promise.all([stage.boundingBox(), renderedMarker.boundingBox()])
  assert.ok(screen && projectedMarker && projectedMarker.x + projectedMarker.width < screen.x,
    'The same marker must be cropped in Game Preview.')
  await verifyG1Visual(page, stage.locator('canvas'))
  await page.screenshot({ path: join(directory, 'editor-preview.png') })
  await enter(views.getByRole('button', { name: 'Scene', exact: true }))
  await frame.waitFor()
}

/** Add a player and a solid on-camera surface alongside the off-frame marker.
 * Their authored boundaries give an independent endpoint for held input. */
async function authorG1Motion(page, explorer, inspector, visualName) {
  await enter(explorer.getByRole('button', { name: visualName, exact: true }))
  await editInspectorField(inspector, 'Object name', 'Linked wall')
  await addComponent(page, inspector, 'Box collider')
  await editInspectorField(inspector, 'X', 680)
  await editInspectorField(inspector, 'Collider width', 48)
  await editInspectorField(inspector, 'Collider height', 60)
  await enter(explorer.getByRole('button', { name: 'Add player', exact: true }))
  await editInspectorField(inspector, 'X', 590)
  await editInspectorField(inspector, 'Y', 270)
}

/** Open an ordinary reusable composition through the editor's portable JSON route. */
async function openFirstAnimation(page) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  const sourceFile = fileURLToPath(new URL('../../../examples/first-animation/first-animation.chorono.json', import.meta.url))
  const { composition: sourceComposition } = JSON.parse(await readFile(sourceFile, 'utf8'))
  await picker.setFiles(sourceFile)
  await page.getByText('Loaded scene from first-animation.chorono.json', { exact: true }).waitFor()
  return sourceComposition
}

/** Measure the real Scene dock in CSS coordinates at the current native zoom. */
async function verifySceneToolRail(workspace, compact = false) {
  const rail = workspace.locator('[data-game-scene-tools]')
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const box = locator => locator.evaluate(node => node.getBoundingClientRect().toJSON())
  await rail.waitFor()
  const [outer, tools, scene, bottom] = await Promise.all([
    workspace.evaluate(node => ({ left: node.getBoundingClientRect().left, width: node.clientWidth })),
    ...[rail, viewport, library].map(box),
  ])
  assert.equal(tools.width, 44, 'The Scene rail occupies 44 CSS px.')
  assert.ok(Math.abs(tools.right - outer.left - outer.width) <= 1 && tools.left >= scene.right - 1,
    `The Scene rail must sit to the right of the viewport without covering it. ${JSON.stringify({ outer, tools, scene })}`)
  assert.ok(tools.bottom <= bottom.y + 1 && bottom.width >= 0.95 * outer.width,
    'The Content Library spans the workbench below the Scene rail.')
  if (!compact) {
    const properties = await box(inspector)
    assert.ok(tools.left >= properties.right - 1 && tools.left <= properties.right + 6,
      'The rail follows the Inspector instead of consuming its contents.')
  }
  return rail
}

/** Open one nonmodal tool through the keyboard while the editable Scene remains visible. */
async function openSceneTool(page, rail, name) {
  await enter(rail.getByRole('button', { name, exact: true }))
  const options = page.getByRole('dialog', { name: `${name} options`, exact: true })
  await options.waitFor()
  return options
}

/** Compare the ghosts on the actual scene canvas with independently expected world positions. */
async function verifyPlacementGhosts(page, positions) {
  await page.waitForFunction(expected => {
    const ghosts = [...document.querySelectorAll('[data-game-placement-ghost]')]
    const values = ghosts.map(node => Number(node.dataset.worldX)).sort((a, b) => a - b)
    return values.length === expected.length && values.every((value, index) => Math.abs(value - expected[index]) < 1e-7)
  }, positions)
}

/** Dismiss successful test exports through the same controls shown to users. */
async function dismissSceneSmokeToasts(page) {
  const messages = page.getByRole('alert').filter({ hasText: /^(?:✓\s*)?(?:Exported (?:scene|chorono-)|Loaded scene from|Project saved|Opened)/ })
    .getByTitle('Dismiss', { exact: true })
  while (await messages.count()) await messages.first().click()
}

/** Prove keyboard focus is also visible, including clipping by a scrolled workbench. */
async function verifyFocusedSceneControl(page, control, requireHeading = true) {
  try {
    await page.waitForFunction(({ node, requireHeading }) => {
      const document = node.ownerDocument
      const visible = target => {
        const { left, top, width, height, right, bottom } = target.getBoundingClientRect()
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
          && target.contains(document.elementFromPoint(left + width / 2, top + height / 2))
      }
      const heading = node.closest('[role="dialog"]')?.querySelector('h2')
      return document.activeElement === node && visible(node) && (!requireHeading || !heading || visible(heading))
    }, { node: await control.elementHandle(), requireHeading }, { timeout: 5000 })
  } catch (cause) {
    const diagnostic = await control.evaluate(node => {
      const { left, top, width, height } = node.getBoundingClientRect()
      const hit = node.ownerDocument.elementFromPoint(left + width / 2, top + height / 2)
      const workspace = node.closest('[aria-label="Game workspace"]')
      return { label: node.getAttribute('aria-label'), focused: node.ownerDocument.activeElement === node,
        frame: [innerWidth, innerHeight], control: node.getBoundingClientRect().toJSON(),
        hit: hit?.outerHTML?.slice(0, 230), workspace: workspace?.getBoundingClientRect().toJSON(), scrollTop: workspace?.scrollTop }
    })
    throw new Error(`The active Scene tool control must be visible. ${JSON.stringify(diagnostic)}`, { cause })
  }
}

/** Let Chromium paint the already-proven candidate before Electron captures its window. */
async function captureSceneToolWindow(application, page, directory, filename) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await captureGameWindow(application, page, directory, filename)
}

/** Build a small linked Actor and a child collider with entity-local ownership. */
async function authorToolActors(page, workspace, sourceComposition) {
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(explorer.getByRole('button', { name: 'Level properties', exact: true }))
  await editInspectorField(inspector, 'Level width', 240)
  await editInspectorField(inspector, 'Level height', 180)
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  const card = await createLibraryDefinition(page, library)
  await enter(card)
  let visualId
  await addComponent(page, inspector, '2D visual', async dialog => {
    const source = dialog.getByRole('combobox', { name: 'Visual source', exact: true })
    const [id] = await source.selectOption({ label: sourceComposition.id })
    visualId = id
  })
  await enter(inspector.getByRole('button', { name: 'Back to scene', exact: true }))
  await page.waitForFunction(node => node.ownerDocument.activeElement === node, await card.elementHandle())
  await enter(library.getByRole('button', { name: 'Place in level', exact: true }))
  await editInspectorField(inspector, 'Object name', 'Gate assembly')
  for (const [field, value] of [['X', 2], ['Y', 90], ['Scale X', 0.1], ['Scale Y', 0.1]]) {
    await editInspectorField(inspector, field, value)
  }
  await enter(explorer.getByRole('button', { name: 'Add wall', exact: true }))
  await editInspectorField(inspector, 'Object name', 'Gate collision')
  await inspector.getByRole('combobox', { name: 'Parent', exact: true }).selectOption({ label: 'Gate assembly' })
  await editInspectorField(inspector, 'X', 520)
  await editInspectorField(inspector, 'Y', 20)
  await enter(explorer.getByRole('button', { name: 'Gate assembly', exact: true }))
  return visualId
}

/** Author a named fixture Actor through the same native project dialog as an editor user. */
async function addNamedSceneActor(page, explorer, name) {
  await enter(explorer.getByRole('button', { name: 'Add empty object', exact: true }))
  const dialog = page.getByRole('dialog', { name: 'New object', exact: true })
  await editInspectorField(dialog, 'Object name', name)
  await dialog.waitFor({ state: 'hidden' })
  await enter(explorer.getByRole('button', { name, exact: true }))
}

/** Verify real drafts, source identity and the single-command Array through the native editor. */
async function exerciseScenePlacementTools(application, page, directory) {
  const sourceComposition = await openFirstAnimation(page)
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, 'Scene Tool Smoke')
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = workspace.getByRole('group', { name: 'Game input viewport', exact: true })
  const rail = await verifySceneToolRail(workspace)
  const snapshot = async label => (await saveProject(application, page, join(fixture, `${label}.chorono.json`))).editorSession.gameWorkspace
  const undo = explorer.getByRole('button', { name: 'Undo', exact: true })
  const redo = explorer.getByRole('button', { name: 'Redo', exact: true })
  const ghosts = workspace.locator('[data-game-placement-ghost]')
  const visualId = await authorToolActors(page, workspace, sourceComposition)
  const before = await snapshot('scene-tool-source')
  const [sourceActor, sourceChild] = before.present.levels[0].entities
  const [definition] = before.present.definitions
  assert.equal(sourceActor.definitionId, definition.id)
  assert.equal(sourceChild.parentId, sourceActor.id)
  assert.equal(definition.components[0].compositionId, visualId)
  await dismissSceneSmokeToasts(page)

  await setWorkArea(application, page)
  await workspace.locator('[data-compact="true"]').waitFor()
  await verifySceneToolRail(workspace, true)
  const arrayButton = rail.getByRole('button', { name: 'Array', exact: true })
  await rail.getByRole('button', { name: 'Select', exact: true }).focus()
  await tabTo(page, arrayButton)
  await page.keyboard.press('Enter')
  const canceled = page.getByRole('dialog', { name: 'Array options', exact: true })
  await canceled.waitFor()
  const count = canceled.getByRole('textbox', { name: 'Count', exact: true })
  await verifyFocusedSceneControl(page, count)
  await count.press('ArrowUp')
  assert.equal(await count.inputValue(), '4')
  await verifyFocusedSceneControl(page, count)
  await captureSceneToolWindow(application, page, directory, '01-array-settings-200-percent.png')
  const compactApply = canceled.getByRole('button', { name: 'Apply', exact: true })
  await tabTo(page, compactApply)
  await verifyFocusedSceneControl(page, compactApply, false)
  await captureSceneToolWindow(application, page, directory, '06-array-apply-200-percent.png')
  await tabTo(page, count, 'Shift+Tab')
  await verifyFocusedSceneControl(page, count, false)
  await count.fill('5')
  await count.press('Enter')
  await page.waitForFunction(node => node.ownerDocument.activeElement !== node, await count.elementHandle())
  await page.keyboard.press('Escape')
  await canceled.waitFor({ state: 'hidden' })
  await verifyFocusedSceneControl(page, arrayButton)
  assert.equal(await ghosts.count(), 0)
  await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1280, 800) })
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  assert.deepEqual(await snapshot('scene-tool-canceled'), before, 'Escape must preserve both source and history.')
  await dismissSceneSmokeToasts(page)

  // Pan the editable canvas to leave visible space around the world-origin mirror line.
  const stage = viewport.locator('[data-panning]')
  await stage.waitFor()
  const area = await stage.boundingBox()
  assert.ok(area)
  const point = { x: area.x + area.width / 2, y: area.y + area.height / 2 }
  await page.mouse.move(point.x, point.y)
  await page.mouse.down({ button: 'middle' })
  try { await page.mouse.move(point.x + 100, point.y, { steps: 5 }) }
  finally { await page.mouse.up({ button: 'middle' }) }

  const clone = await openSceneTool(page, rail, 'Clone')
  await verifyPlacementGhosts(page, [26, 78])
  await captureSceneToolWindow(application, page, directory, '02-linked-clone-preview.png')
  await enter(clone.getByRole('button', { name: 'Apply', exact: true }))
  await clone.waitFor({ state: 'hidden' })
  await verifyG1Visual(page, viewport.locator('canvas').nth(1))
  const cloned = await snapshot('scene-tool-clone')
  const [root, child, linked, linkedChild] = cloned.present.levels[0].entities
  assert.deepEqual([root, child], [sourceActor, sourceChild])
  assert.notEqual(linked.id, root.id)
  assert.notEqual(linkedChild.id, child.id)
  assert.equal(linked.definitionId, root.definitionId)
  assert.deepEqual(cloned.present.definitions, before.present.definitions)
  assert.equal(linkedChild.parentId, linked.id)
  assert.equal(linked.transform.x, 26)
  assert.equal(linked.transform.y, 90)
  assert.deepEqual(linkedChild.transform, child.transform)
  assert.notEqual(linkedChild.components[0].id, child.components[0].id)
  assert.deepEqual({ ...linkedChild.components[0], id: child.components[0].id }, child.components[0])
  assert.equal(cloned.past.length, before.past.length + 1)
  await enter(undo)

  // Make intentionally unsupported collision data through composition order.
  // Typing a non-axis-aligned pose on an existing collider is now rejected.
  await addNamedSceneActor(page, explorer, 'Rotated box check')
  await inspector.getByRole('combobox', { name: 'Parent', exact: true }).selectOption({ label: 'Gate assembly' })
  await editInspectorField(inspector, 'Rotation', 45)
  await addComponent(page, inspector, 'Box collider')
  await enter(explorer.getByRole('button', { name: 'Gate assembly', exact: true }))
  const rejected = await openSceneTool(page, rail, 'Mirror')
  await rejected.getByRole('alert').filter({ hasText: /Rotated boxes.*Rotated box check/ }).waitFor()
  assert.equal(await rejected.getByRole('button', { name: 'Apply', exact: true }).isDisabled(), true)
  assert.equal(await ghosts.count(), 0)
  await enter(rejected.getByRole('button', { name: 'Cancel', exact: true }))
  for (let edits = 0; edits < 4; edits += 1) await enter(undo)
  await enter(explorer.getByRole('button', { name: 'Gate assembly', exact: true }))
  await dismissSceneSmokeToasts(page)

  const array = await openSceneTool(page, rail, 'Array')
  assert.equal(await array.getByRole('textbox', { name: 'Count', exact: true }).inputValue(), '3')
  await array.getByRole('combobox', { name: 'Array axis', exact: true }).selectOption('x')
  await editInspectorField(array, 'Spacing', 10)
  await verifyPlacementGhosts(page, [12, 22, 64, 74])
  await captureSceneToolWindow(application, page, directory, '03-array-preview.png')
  await enter(array.getByRole('button', { name: 'Apply', exact: true }))
  await array.waitFor({ state: 'hidden' })
  const arrayed = await snapshot('scene-tool-array')
  const copies = arrayed.present.levels[0].entities
  const roots = copies.filter(actor => !actor.parentId)
  assert.deepEqual(roots.map(actor => actor.transform.x), [2, 12, 22])
  assert.deepEqual(roots.map(actor => actor.definitionId), Array(3).fill(definition.id))
  assert.equal(copies.length, 6)
  assert.equal(arrayed.past.length, before.past.length + 1)
  await enter(undo)
  assert.deepEqual((await snapshot('scene-tool-array-undone')).present, before.present)
  await enter(redo)
  assert.deepEqual((await snapshot('scene-tool-array-redone')).present, arrayed.present)
  await dismissSceneSmokeToasts(page)

  await enter(explorer.getByRole('button', { name: 'Gate assembly', exact: true }))
  const mirror = await openSceneTool(page, rail, 'Mirror')
  await mirror.getByRole('combobox', { name: 'Mirror axis', exact: true }).selectOption('x')
  await mirror.getByRole('combobox', { name: 'Mirror origin', exact: true }).selectOption('world')
  await verifyPlacementGhosts(page, [-54, -2])
  await captureSceneToolWindow(application, page, directory, '04-mirror-preview.png')
  await enter(mirror.getByRole('button', { name: 'Apply', exact: true }))
  await mirror.waitFor({ state: 'hidden' })
  const mirrored = await snapshot('scene-tool-mirror')
  const [flipped, attached, ...unchanged] = mirrored.present.levels[0].entities
  assert.deepEqual(flipped, { ...sourceActor, transform: { ...sourceActor.transform, x: -2, scaleX: -0.1 } })
  assert.deepEqual(attached, sourceChild)
  assert.deepEqual(unchanged, copies.slice(2))
  assert.equal(mirrored.past.length, arrayed.past.length + 1)

  const controls = workspace.getByRole('group', { name: 'Game preview controls', exact: true })
  const views = workspace.getByRole('group', { name: 'Game viewport views', exact: true })
  const status = workspace.getByLabel('Game preview status')
  await enter(views.getByRole('button', { name: 'Game Preview', exact: true }))
  for (const name of ['Clone', 'Array', 'Mirror']) assert.equal(await rail.getByRole('button', { name, exact: true }).isDisabled(), true)
  await enter(controls.getByRole('button', { name: 'Play Game', exact: true }))
  await status.getByText('Running instance', { exact: true }).waitFor()
  for (const name of ['Clone', 'Array', 'Mirror']) assert.equal(await rail.getByRole('button', { name, exact: true }).isDisabled(), true)
  assert.equal(await ghosts.count(), 0)
  await enter(controls.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  await enter(views.getByRole('button', { name: 'Scene', exact: true }))
  const saved = await saveFolder(application, page, 'Scene Tool Smoke')
  assert.deepEqual(saved.data.editorSession.gameWorkspace, mirrored)
  return { saved, expected: mirrored, evidence: {
    actorId: sourceActor.id, childId: sourceChild.id, sourceId: definition.id, compositionId: visualId,
    cloneActorId: linked.id, cloneChildId: linkedChild.id, cloneColliderId: linkedChild.components[0].id,
    arrayXs: roots.map(actor => actor.transform.x), mirroredX: flipped.transform.x, mirroredScaleX: flipped.transform.scaleX,
    railCssPx: 44, wideContentSize: [1280, 800], compactContentSize: [820, 560], compactZoom: 2,
    singleArrayUndo: true, canceledWithoutHistory: true, compactFocusVisible: true, compactApplyKeyboardVisible: true,
    rejectedRotatedCollider: true, gamePreviewIsReadonly: true,
  } }
}

/** Switch Scene projection through the normal settings dialog in the native host. */
async function selectSceneProjection(page, workspace, projection) {
  await enter(workspace.getByRole('button', { name: 'Viewport Settings', exact: true }))
  const dialog = page.getByRole('dialog', { name: 'Viewport Settings', exact: true })
  await dialog.getByRole('combobox', { name: 'View', exact: true }).selectOption(projection)
  await enter(dialog.getByRole('button', { name: 'Done', exact: true }))
  await dialog.waitFor({ state: 'hidden' })
}

/** Keep the current transform mode if settings survived the previous command. */
async function sceneTransformOptions(page, rail, name) {
  const options = page.getByRole('dialog', { name: `${name} options`, exact: true })
  return await options.isVisible() ? options : openSceneTool(page, rail, name)
}

/** Compare a measured pose against independently expected component values. */
function assertScenePose(actual, expected, tolerance = 1e-7) {
  for (const [field, value] of Object.entries(expected)) {
    assert.ok(Math.abs(actual[field] - value) <= tolerance, `Expected ${field}=${value}, got ${actual[field]} (tolerance ${tolerance}).`)
  }
}

/** Perform a real captured pointer gesture between two CSS-pixel points. */
async function dragSceneHandle(page, handle, destination, during) {
  const box = await handle.boundingBox()
  assert.ok(box, 'The Scene transform handle must have a visible hit area.')
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const end = destination(start)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  try {
    await page.mouse.move(end.x, end.y, { steps: 5 })
    await during?.(end)
  } finally { await page.mouse.up() }
}

/** Tie a pointer gesture to the actual projection without deriving expected
 * project coordinates from the same transform implementation as the test.
 */
async function dragSceneGizmo(page, handle, gizmo, worldDelta, during) {
  const matrix = JSON.parse(await gizmo.getAttribute('data-world-to-frame'))
  assert.equal(matrix.length, 6)
  assert.ok(matrix.every(Number.isFinite))
  const [a, b, c, d] = matrix
  await dragSceneHandle(page, handle, start => ({
    x: start.x + a * worldDelta.x + c * worldDelta.y, y: start.y + b * worldDelta.x + d * worldDelta.y,
  }), during)
}

/** Add a linked visual under a 90° parent, separately from the collider fixture. */
async function authorTransformActors(page, workspace, sourceComposition) {
  const visualId = await authorToolActors(page, workspace, sourceComposition)
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  await addNamedSceneActor(page, explorer, 'Transform Parent')
  for (const [field, value] of [['X', 120], ['Y', 90], ['Rotation', 90]]) await editInspectorField(inspector, field, value)
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  await enter(library.getByRole('button', { name: 'Place in level', exact: true }))
  await editInspectorField(inspector, 'Object name', 'Hinge Leaf')
  await inspector.getByRole('combobox', { name: 'Parent', exact: true }).selectOption({ label: 'Transform Parent' })
  for (const [field, value] of [['X', 40], ['Y', 0], ['Rotation', 0], ['Scale X', 0.1], ['Scale Y', 0.1]]) {
    await editInspectorField(inspector, field, value)
  }
  return visualId
}

/** Exercise all four Scene transform modes and read their exact source history
 * through the normal saved JSON path rather than the renderer's state.
 */
async function exerciseSceneTransforms(application, page, directory) {
  const sourceComposition = await openFirstAnimation(page)
  const window = await application.browserWindow(page)
  const title = 'Scene Transform Smoke'
  await window.evaluate(native => native.setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, title)
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = workspace.getByRole('group', { name: 'Game input viewport', exact: true })
  const rail = await verifySceneToolRail(workspace)
  const snapshot = async label => (await saveProject(application, page, join(fixture, `transform-${label}.chorono.json`))).editorSession.gameWorkspace
  const undo = explorer.getByRole('button', { name: 'Undo', exact: true })
  const redo = explorer.getByRole('button', { name: 'Redo', exact: true })
  const select = name => enter(explorer.getByRole('button', { name, exact: true }))
  const tool = name => sceneTransformOptions(page, rail, name)
  const gizmo = viewport.locator('[data-game-transform-gizmo]')
  const handle = name => gizmo.getByRole('button', { name, exact: true })
  const ghosts = viewport.locator('[data-game-placement-ghost]')
  const ghostOutline = ghosts.first().locator(':scope > div').first()
  const actor = (state, name = 'Hinge Leaf') => state.present.levels[0].entities.find(entity => entity.name === name)
  const worldSnapshot = async () => ({
    x: Number(await gizmo.getAttribute('data-world-x')), y: Number(await gizmo.getAttribute('data-world-y')),
  })
  const visualId = await authorTransformActors(page, workspace, sourceComposition)
  const before = await snapshot('source')
  const leaf = actor(before)
  assert.equal(leaf.definitionId, before.present.definitions[0].id)
  assert.equal(before.present.definitions[0].components[0].compositionId, visualId)
  assert.equal(leaf.parentId, actor(before, 'Transform Parent').id)
  assertScenePose(leaf.transform, { x: 40, y: 0, rotation: 0, scaleX: 0.1, scaleY: 0.1 })
  await dismissSceneSmokeToasts(page)

  const chooseWorldMove = async () => {
    const move = await tool('Move')
    await move.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'World' })
    await move.getByRole('combobox', { name: 'Position snap', exact: true }).selectOption({ label: 'Off' })
    return move
  }
  await chooseWorldMove()
  assertScenePose(await worldSnapshot(), { x: 120, y: 130 })
  await dragSceneGizmo(page, handle('Move X handle'), gizmo, { x: 10, y: 0 }, async () => {
    await ghostOutline.waitFor()
    await captureSceneToolWindow(application, page, directory, '01-world-move-preview.png')
  })
  await ghosts.first().waitFor({ state: 'detached' })
  const moved = await snapshot('moved')
  assertScenePose(actor(moved).transform, { x: 40, y: -10 }, 0.75)
  assert.equal(moved.past.length, before.past.length + 1)
  assert.deepEqual(moved.past.at(-1), before.present)
  await enter(undo)
  assert.deepEqual((await snapshot('move-undone')).present, before.present)
  await enter(redo)
  assert.deepEqual((await snapshot('move-redone')).present, moved.present)
  await dismissSceneSmokeToasts(page)

  await selectSceneProjection(page, workspace, '2.5d')
  await select('Hinge Leaf')
  const isometricTool = await chooseWorldMove()
  const isometricDelta = isometricTool.getByRole('textbox', { name: 'Delta X', exact: true })
  await dragSceneGizmo(page, handle('Move X handle'), gizmo, { x: 10, y: 0 }, async () => {
    await ghostOutline.waitFor()
    await page.waitForFunction(input => input.value === '10', await isometricDelta.elementHandle())
    await captureSceneToolWindow(application, page, directory, '02-isometric-move-preview.png')
  })
  await ghosts.first().waitFor({ state: 'detached' })
  const isometric = await snapshot('isometric')
  assertScenePose(actor(isometric).transform, { x: actor(moved).transform.x, y: actor(moved).transform.y - 10 }, 0.85)
  assert.equal(isometric.past.length, moved.past.length + 1)
  await enter(undo)
  await selectSceneProjection(page, workspace, '2d')

  await select('Hinge Leaf')
  await chooseWorldMove()
  await dragSceneGizmo(page, handle('Move X handle'), gizmo, { x: 25, y: 0 }, async () => {
    await ghostOutline.waitFor()
    await page.keyboard.press('Escape')
  })
  await ghosts.first().waitFor({ state: 'detached' })
  const leafRow = explorer.getByRole('button', { name: 'Hinge Leaf', exact: true })
  const moveTool = rail.getByRole('button', { name: 'Move', exact: true })
  assert.equal(await leafRow.getAttribute('aria-pressed'), 'true')
  assert.equal(await moveTool.getAttribute('aria-pressed'), 'true')
  assert.equal(await gizmo.getAttribute('data-game-transform-gizmo'), 'move')
  const escaped = await snapshot('escaped')
  assert.deepEqual(escaped.present, moved.present)
  assert.deepEqual(escaped.past, moved.past)
  await dismissSceneSmokeToasts(page)

  await chooseWorldMove()
  await page.evaluate(() => window.addEventListener('gotpointercapture', event => {
    window.choronoSmokeCapture = { element: event.target, id: event.pointerId }
  }, { capture: true, once: true }))
  await dragSceneGizmo(page, handle('Move X handle'), gizmo, { x: 30, y: 0 }, async end => {
    await ghostOutline.waitFor()
    const released = await page.evaluate(() => {
      const capture = window.choronoSmokeCapture
      delete window.choronoSmokeCapture
      if (!capture?.element.hasPointerCapture(capture.id)) return false
      capture.element.releasePointerCapture(capture.id)
      return true
    })
    assert.equal(released, true, 'The test must release an active native pointer capture.')
    await page.mouse.move(end.x + 1, end.y)
    await ghosts.first().waitFor({ state: 'detached' })
  })
  assert.equal(await leafRow.getAttribute('aria-pressed'), 'true')
  assert.equal(await moveTool.getAttribute('aria-pressed'), 'true')
  assert.equal(await gizmo.getAttribute('data-game-transform-gizmo'), 'move')
  assert.deepEqual(await snapshot('capture-lost'), escaped)
  await viewport.locator('[data-panning]').click({ position: { x: 3, y: 3 } })
  assert.equal(await leafRow.getAttribute('aria-pressed'), 'false', 'The next independent background click must still clear selection.')

  await select('Gate collision')
  await editInspectorField(inspector, 'Rotation', 45)
  const inspectorError = page.getByRole('alert').filter({ hasText: /Rotated boxes.*Gate collision/ })
  await inspectorError.waitFor()
  await componentNumber(page, inspector, 'Rotation', 0)
  const dismissInspectorError = inspectorError.getByTitle('Dismiss', { exact: true })
  if (await dismissInspectorError.isVisible()) await dismissInspectorError.click()
  assert.deepEqual(await snapshot('inspector-rejected'), escaped, 'Inspector must share the rotated-box validation.')
  await select('Gate assembly')
  const rejected = await tool('Rotate')
  await editInspectorField(rejected, 'Angle', 45)
  await rejected.getByRole('alert').filter({ hasText: /Rotated boxes.*Gate collision/ }).waitFor()
  assert.equal(await rejected.getByRole('button', { name: 'Apply', exact: true }).isDisabled(), true)
  await enter(rejected.getByRole('button', { name: 'Cancel', exact: true }))
  await dismissSceneSmokeToasts(page)

  await select('Hinge Leaf')
  const pivot = await tool('Pivot')
  await pivot.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'Local' })
  await editInspectorField(pivot, 'Pivot X offset', 5)
  await enter(pivot.getByRole('button', { name: 'Apply', exact: true }))
  const typedPivot = await snapshot('pivot-typed')
  assert.deepEqual(actor(typedPivot).transform, actor(moved).transform)
  assertScenePose(actor(typedPivot).manipulationPivot2d, { x: 50, y: 0 })
  await enter(undo)
  await dismissSceneSmokeToasts(page)

  const pivotDrag = await tool('Pivot')
  await pivotDrag.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'Local' })
  await pivotDrag.getByRole('combobox', { name: 'Position snap', exact: true }).selectOption({ label: 'Pixel' })
  const pivotBeforeDrag = await gizmo.evaluate(node => node.getBoundingClientRect().top)
  await dragSceneGizmo(page, handle('Pivot X handle'), gizmo, { x: 0, y: 5 }, async () => {
    await page.waitForFunction(({ node, before }) => node.getBoundingClientRect().top > before + 2,
      { node: await gizmo.elementHandle(), before: pivotBeforeDrag })
    await captureSceneToolWindow(application, page, directory, '03-pivot-preview.png')
  })
  const pivoted = await snapshot('pivoted')
  assert.deepEqual(actor(pivoted).transform, actor(moved).transform)
  assertScenePose(actor(pivoted).manipulationPivot2d, { x: 50, y: 0 })
  assert.equal(pivoted.past.length, moved.past.length + 1)
  await dismissSceneSmokeToasts(page)
  const fixed = { x: -actor(moved).transform.y + 120, y: actor(moved).transform.x + 95 }
  assertScenePose(await worldSnapshot(), fixed)

  const rotate = await tool('Rotate')
  await rotate.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'World' })
  await enter(rotate.getByRole('button', { name: 'Hide tool options', exact: true }))
  await rotate.waitFor({ state: 'hidden' })
  await enter(handle('Rotate handle'))
  await rotate.waitFor()
  const center = await gizmo.evaluate(node => {
    const bounds = node.getBoundingClientRect()
    return { x: bounds.x, y: bounds.y }
  })
  await page.keyboard.down('Shift')
  try {
    await dragSceneHandle(page, handle('Rotate handle'),
      start => ({ x: center.x + center.y - start.y, y: center.y + start.x - center.x }), async () => {
        await ghostOutline.waitFor()
        await captureSceneToolWindow(application, page, directory, '04-rotate-preview.png')
      })
  } finally { await page.keyboard.up('Shift') }
  await ghosts.first().waitFor({ state: 'detached' })
  const rotated = await snapshot('rotated')
  const movedTransform = actor(moved).transform
  assertScenePose(actor(rotated).transform, { x: movedTransform.x + 5, y: movedTransform.y - 5, rotation: 90 })
  assertScenePose(await worldSnapshot(), fixed)
  assert.equal(rotated.past.length, pivoted.past.length + 1)
  await dismissSceneSmokeToasts(page)

  const scale = await tool('Scale')
  await scale.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'Local' })
  await dragSceneHandle(page, handle('Scale X handle'), start => ({ x: start.x - 100, y: start.y }), async () => {
    await ghostOutline.waitFor()
    await captureSceneToolWindow(application, page, directory, '05-local-scale-preview.png')
  })
  await ghosts.first().waitFor({ state: 'detached' })
  const scaled = await snapshot('scaled')
  assertScenePose(actor(scaled).transform, { x: movedTransform.x + 5, y: movedTransform.y - 10 }, 0.08)
  assertScenePose(actor(scaled).transform, { scaleX: 0.2, scaleY: 0.1 }, 0.002)
  assertScenePose(await worldSnapshot(), fixed)
  assert.equal(scaled.past.length, rotated.past.length + 1)
  await dismissSceneSmokeToasts(page)

  const selectTool = rail.getByRole('button', { name: 'Select', exact: true })
  await enter(selectTool)
  await setWorkArea(application, page)
  await workspace.locator('[data-compact="true"]').waitFor()
  await verifySceneToolRail(workspace, true)
  await selectTool.focus()
  await tabTo(page, rail.getByRole('button', { name: 'Move', exact: true }))
  await page.keyboard.press('Enter')
  const compactMove = page.getByRole('dialog', { name: 'Move options', exact: true })
  const space = compactMove.getByRole('combobox', { name: 'Transform space', exact: true })
  const deltaX = compactMove.getByRole('textbox', { name: 'Delta X', exact: true })
  await compactMove.waitFor()
  await verifyFocusedSceneControl(page, deltaX)
  await tabTo(page, space)
  await verifyFocusedSceneControl(page, space, false)
  await space.selectOption({ label: 'World' })
  await tabTo(page, deltaX, 'Shift+Tab')
  await deltaX.press('ArrowUp')
  assert.equal(Number(await deltaX.inputValue()), 1)
  const apply = compactMove.getByRole('button', { name: 'Apply', exact: true })
  await tabTo(page, apply)
  await verifyFocusedSceneControl(page, apply, false)
  await captureSceneToolWindow(application, page, directory, '06-keyboard-200-percent.png')
  await page.keyboard.press('Enter')
  await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1280, 800) })
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  const edited = await snapshot('keyboard-move')
  assertScenePose(actor(edited).transform, { x: actor(scaled).transform.x, y: actor(scaled).transform.y - 1 })
  assert.equal(edited.past.length, scaled.past.length + 1)
  assertScenePose(actor(edited).manipulationPivot2d, { x: 50, y: 0 })

  const views = workspace.getByRole('group', { name: 'Game viewport views', exact: true })
  const transport = workspace.getByRole('group', { name: 'Game preview controls', exact: true })
  const status = workspace.getByLabel('Game preview status')
  await enter(views.getByRole('button', { name: 'Game Preview', exact: true }))
  await enter(transport.getByRole('button', { name: 'Play Game', exact: true }))
  await status.getByText('Running instance', { exact: true }).waitFor()
  for (const name of ['Move', 'Rotate', 'Scale', 'Pivot']) {
    assert.equal(await rail.getByRole('button', { name, exact: true }).isDisabled(), true)
  }
  assert.equal(await gizmo.count(), 0)
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  await enter(views.getByRole('button', { name: 'Scene', exact: true }))
  const saved = await saveFolder(application, page, title)
  assert.deepEqual(saved.data.editorSession.gameWorkspace, edited)
  return { saved, expected: edited, evidence: {
    actorId: leaf.id, parentId: leaf.parentId, worldMoveLocal: actor(moved).transform,
    isometricMoveLocal: actor(isometric).transform, isometricDisplayedDelta: '10', pivot: actor(edited).manipulationPivot2d,
    fixedPivotWorld: fixed, rotated: actor(rotated).transform, scaled: actor(scaled).transform,
    keyboardMoveAtZoom2: true, escapedDraft: true, lostCaptureDiscardedDraft: true, canceledGesturesPreservedSelection: true,
    inspectorRejectedRotatedBox: true, keyboardGizmoOpensOptions: true, playTransformLocked: true,
  } }
}

/** Exercise grouped selection, transform ownership and mixed values through the native Game editor. */
async function exerciseSceneMultiselect(application, page, directory) {
  const sourceComposition = await openFirstAnimation(page)
  const title = 'Scene Multi-select Smoke'
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  await enter(modes.getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, title)
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const viewport = workspace.getByRole('group', { name: 'Game input viewport', exact: true })
  const rail = await verifySceneToolRail(workspace)
  const row = name => explorer.getByRole('button', { name, exact: true })
  const viewActor = name => viewport.getByRole('button', { name: `Select ${name}`, exact: true })
  const names = ['Gate assembly', 'Gate collision', 'Transform Parent', 'Hinge Leaf']
  const [gate, collision, parent, leaf] = names
  const actor = (state, name) => state.present.levels[0].entities.find(entity => entity.name === name)
  const snapshot = async label => (await saveProject(application, page, join(fixture, `multiselect-${label}.chorono.json`))).editorSession.gameWorkspace
  const gizmo = viewport.locator('[data-game-transform-gizmo]')
  const handle = gizmo.getByRole('button', { name: 'Move X handle', exact: true })
  const ghosts = viewport.locator('[data-game-placement-ghost]')

  /** The two selection surfaces must expose the same set and primary Actor. */
  const verifySelection = async (selected, primary) => {
    for (const name of names) {
      for (const control of [row(name), viewActor(name)]) {
        assert.equal(await control.getAttribute('aria-pressed'), String(selected.includes(name)), `Selection of ${name}`)
        assert.equal(await control.getAttribute('data-primary') === 'true', name === primary, `Primary state of ${name}`)
      }
    }
  }
  /** Compare all candidate poses with independent world positions from the fixture. */
  const verifyGroupPreview = async (expected = [[12, 90], [64, 92], [130, 90], [130, 130]]) => {
    await page.waitForFunction(expected => {
      const actual = [...document.querySelectorAll('[data-game-placement-ghost]')]
        .map(node => ({ x: Number(node.dataset.worldX), y: Number(node.dataset.worldY) }))
      return expected.length === actual.length && expected.every(([x, y]) =>
        actual.some(pose => Math.abs(pose.x - x) < 0.01 && Math.abs(pose.y - y) < 0.01))
    }, expected)
    await ghosts.first().locator(':scope > div').first().waitFor()
  }

  const visualId = await authorTransformActors(page, workspace, sourceComposition)
  const before = await snapshot('source')
  assert.deepEqual(before.present.levels[0].entities.map(entity => entity.name), names)
  assert.equal(actor(before, collision).parentId, actor(before, gate).id)
  assert.equal(actor(before, leaf).parentId, actor(before, parent).id)
  assert.equal(actor(before, leaf).definitionId, before.present.definitions[0].id)
  assert.equal(before.present.definitions[0].components[0].compositionId, visualId)
  await dismissSceneSmokeToasts(page)

  await enter(row(gate))
  await verifySelection([gate], gate)
  await row(gate).press('Shift+ArrowDown')
  assert.equal(await row(collision).evaluate(node => node.ownerDocument.activeElement === node), true)
  await verifySelection([gate, collision], collision)
  await row(collision).press('ArrowDown')
  assert.equal(await row(parent).evaluate(node => node.ownerDocument.activeElement === node), true)
  await verifySelection([gate, collision], collision)
  await row(parent).press('Control+Enter')
  await verifySelection([gate, collision, parent], parent)
  await viewActor(leaf).click({ modifiers: ['Meta'] })
  await verifySelection(names, leaf)
  await viewActor(leaf).click({ modifiers: ['Meta'] })
  await verifySelection([gate, collision, parent], gate)
  await viewActor(leaf).click({ modifiers: ['Meta'] })
  await verifySelection(names, leaf)
  await enter(modes.getByRole('button', { name: '2D Graphics', exact: true }))
  await workspace.waitFor({ state: 'hidden' })
  await enter(modes.getByRole('button', { name: 'Game', exact: true }))
  await workspace.waitFor()
  await verifySelection(names, leaf)
  await inspector.getByText('4 Actors selected', { exact: true }).waitFor()
  await inspector.locator('[data-game-transform-root-count="2"]').waitFor()
  await inspector.getByText(leaf, { exact: true }).waitFor()
  await inspector.getByText(parent, { exact: true }).waitFor()
  const mixedX = inspector.getByRole('textbox', { name: 'X', exact: true })
  assert.equal(await mixedX.getAttribute('placeholder'), 'Mixed')
  assert.equal(await mixedX.getAttribute('aria-description'), 'Mixed values')
  assert.equal(await mixedX.inputValue(), '')
  for (const name of ['Clone', 'Array']) assert.equal(await rail.getByRole('button', { name, exact: true }).isDisabled(), true)
  await captureSceneToolWindow(application, page, directory, '01-group-inspector.png')

  const move = await openSceneTool(page, rail, 'Move')
  await move.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'World' })
  await move.getByRole('combobox', { name: 'Position snap', exact: true }).selectOption({ label: 'Off' })
  const roots = [actor(before, gate).id, actor(before, parent).id]
  assert.deepEqual(JSON.parse(await gizmo.getAttribute('data-transform-roots')), roots)
  assert.equal(await gizmo.getAttribute('data-transform-primary-root'), roots[1])
  assertScenePose({ x: Number(await gizmo.getAttribute('data-world-x')), y: Number(await gizmo.getAttribute('data-world-y')) },
    { x: 120, y: 90 })
  await dragSceneGizmo(page, handle, gizmo, { x: 10, y: 0 }, async () => {
    await verifyGroupPreview()
    await captureSceneToolWindow(application, page, directory, '02-group-move-preview.png')
    await page.keyboard.press('Escape')
  })
  await ghosts.first().waitFor({ state: 'detached' })
  await verifySelection(names, leaf)
  assert.deepEqual(await snapshot('escaped'), before)
  await dismissSceneSmokeToasts(page)

  await dragSceneGizmo(page, handle, gizmo, { x: 10, y: 0 }, () => verifyGroupPreview())
  await ghosts.first().waitFor({ state: 'detached' })
  await verifySelection(names, leaf)
  const moved = await snapshot('moved')
  assertScenePose(actor(moved, gate).transform, { x: 12, y: 90 }, 0.01)
  assertScenePose(actor(moved, parent).transform, { x: 130, y: 90 }, 0.01)
  for (const child of [collision, leaf]) assert.deepEqual(actor(moved, child), actor(before, child))
  assert.equal(moved.past.length, before.past.length + 1)
  assert.deepEqual(moved.past.at(-1), before.present)
  await enter(row('Undo'))
  assert.deepEqual((await snapshot('move-undone')).present, before.present)
  await verifySelection(names, leaf)
  await enter(row('Redo'))
  assert.deepEqual((await snapshot('move-redone')).present, moved.present)
  await dismissSceneSmokeToasts(page)

  const rejected = await openSceneTool(page, rail, 'Rotate')
  await rejected.getByRole('combobox', { name: 'Transform space', exact: true }).selectOption({ label: 'World' })
  await editInspectorField(rejected, 'Angle', 45)
  await rejected.getByRole('alert').filter({ hasText: /Rotated boxes.*Gate collision/ }).waitFor()
  assert.equal(await rejected.getByRole('button', { name: 'Apply', exact: true }).isDisabled(), true)
  assert.equal(await ghosts.count(), 0)
  await enter(rejected.getByRole('button', { name: 'Cancel', exact: true }))
  await verifySelection(names, leaf)
  assert.deepEqual(await snapshot('rotate-rejected'), moved)
  await dismissSceneSmokeToasts(page)

  const mixedRotation = inspector.getByRole('textbox', { name: 'Rotation', exact: true })
  assert.equal(await mixedRotation.getAttribute('placeholder'), 'Mixed')
  await editInspectorField(inspector, 'Rotation', 45)
  const inspectorError = page.getByRole('alert').filter({ hasText: /Rotated boxes.*Gate collision/ })
  await inspectorError.waitFor()
  await page.waitForFunction(input => input.value === '' && input.placeholder === 'Mixed', await mixedRotation.elementHandle())
  const dismiss = inspectorError.getByTitle('Dismiss', { exact: true })
  if (await dismiss.isVisible()) await dismiss.click()
  assert.deepEqual(await snapshot('absolute-rotation-rejected'), moved)
  await dismissSceneSmokeToasts(page)

  const mirror = await openSceneTool(page, rail, 'Mirror')
  await mirror.getByRole('combobox', { name: 'Mirror axis', exact: true }).selectOption('x')
  await mirror.getByRole('combobox', { name: 'Mirror origin', exact: true }).selectOption('selection')
  const selectionLineX = actor(moved, parent).transform.x
  const mirroredGateX = 2 * selectionLineX - actor(moved, gate).transform.x
  // The gate collider was 52 units to its root's right. The leaf shares its
  // parent's world X because its 40-unit local X follows the parent's 90° turn.
  await verifyGroupPreview([[mirroredGateX, 90], [mirroredGateX - 52, 92], [selectionLineX, 90], [selectionLineX, 130]])
  await captureSceneToolWindow(application, page, directory, '03-group-mirror-preview.png')
  await enter(mirror.getByRole('button', { name: 'Apply', exact: true }))
  await mirror.waitFor({ state: 'hidden' })
  await verifySelection(names, leaf)
  const reflected = await snapshot('mirrored')
  assertScenePose(actor(reflected, gate).transform, { x: mirroredGateX, y: 90, scaleX: -0.1 })
  assertScenePose(actor(reflected, parent).transform, { x: selectionLineX, y: 90, scaleX: -1, rotation: -90 })
  for (const child of [collision, leaf]) assert.deepEqual(actor(reflected, child), actor(moved, child))
  assert.equal(reflected.past.length, moved.past.length + 1)
  assert.deepEqual(reflected.past.at(-1), moved.present)
  await enter(row('Undo'))
  const mirrorUndone = await snapshot('mirror-undone')
  assert.deepEqual(mirrorUndone.present, moved.present)
  assert.deepEqual(mirrorUndone.past, moved.past)
  await verifySelection(names, leaf)
  await dismissSceneSmokeToasts(page)

  await setWorkArea(application, page)
  await workspace.locator('[data-compact="true"]').waitFor()
  await showGamePanel(page, 'Game Inspector', inspector)
  const inspectorTab = page.getByRole('tab', { name: 'Game Inspector', exact: true })
  await inspectorTab.focus()
  await tabTo(page, mixedX)
  await verifyFocusedSceneControl(page, mixedX, false)
  assert.equal(await mixedX.getAttribute('placeholder'), 'Mixed')
  assert.equal(await mixedX.inputValue(), '')
  await captureSceneToolWindow(application, page, directory, '04-mixed-keyboard-200-percent.png')
  await mixedX.fill('200')
  await page.keyboard.press('Escape')
  assert.equal(await mixedX.inputValue(), '')
  const primaryX = actor(moved, parent).transform.x
  await mixedX.fill(String(primaryX))
  await page.keyboard.press('Enter')
  await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1280, 800) })
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  const edited = await snapshot('mixed-x')
  await verifySelection(names, leaf)
  assert.equal(actor(edited, gate).transform.x, primaryX)
  assert.equal(actor(edited, parent).transform.x, primaryX)
  assert.deepEqual(actor(edited, parent), actor(moved, parent))
  for (const child of [collision, leaf]) assert.deepEqual(actor(edited, child), actor(moved, child))
  assert.equal(edited.past.length, moved.past.length + 1)
  assert.deepEqual(edited.past.at(-1), moved.present)
  assert.equal(Number(await mixedX.inputValue()), primaryX)
  assert.notEqual(await mixedX.getAttribute('placeholder'), 'Mixed')
  const saved = await saveFolder(application, page, title)
  assert.deepEqual(saved.data.editorSession.gameWorkspace, edited)
  return { saved, expected: edited, evidence: {
    selectedIds: names.map(name => actor(before, name).id),
    primaryId: actor(before, leaf).id,
    transformRootIds: roots,
    movedRootXs: [actor(moved, gate).transform.x, actor(moved, parent).transform.x],
    mirrorLineX: selectionLineX,
    reflectedRootXs: [actor(reflected, gate).transform.x, actor(reflected, parent).transform.x],
    mixedAbsoluteX: primaryX,
    explorerShiftRangeKeyboard: true,
    explorerControlEnterAndViewportCommandClickToggle: true,
    samePrimaryAcrossViewsAndModes: true,
    groupPreviewCancellationPreservedSourceAndSelection: true,
    selectedChildrenInheritedExactlyOnce: true,
    singleMoveUndoRedo: true,
    singleSharedMirrorAndUndo: true,
    relativeAndAbsolutePeerColliderRejection: true,
    absoluteValueEqualToPrimaryAppliedToPeer: true,
    compactMixedKeyboardAtZoom2: true,
  } }
}

/** Open a saved 2D source and author a camera, visual and off-screen marker through the native editor. */
async function authorG1Level(application, page, directory) {
  const sourceComposition = await openFirstAnimation(page)
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, 'G1 Same Source')

  const initial = (await saveProject(application, page, join(fixture, 'blank.chorono.json'))).editorSession.gameWorkspace.present
  assert.equal(initial.levels.length, 1)
  assert.deepEqual(initial.levels[0].entities, [])
  assert.deepEqual(initial.levels[0].spawns, [])
  assert.ok(initial.levels[0].camera2d?.id)
  const status = page.getByLabel('Game preview status')
  const transport = page.getByRole('group', { name: 'Game preview controls' })
  await enter(transport.getByRole('button', { name: 'Play Game', exact: true }))
  await status.getByText('Running instance', { exact: true }).waitFor()
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  await chooseCommand(page, 'Window', 'Show Project')
  const tree = page.getByRole('region', { name: 'Project tree', exact: true })
  const composition = tree.locator('[data-project-2d-scene]').first()
  const viewport = page.getByRole('group', { name: 'Game input viewport' })
  await composition.dragTo(viewport.locator('[data-panning]'))
  await enter(tree.getByRole('button', { name: 'Hide Project panel', exact: true }))

  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await inspector.getByRole('heading', { name: 'Inspector Scene instance', exact: true }).waitFor()
  const x = inspector.getByRole('textbox', { name: 'X', exact: true })
  const y = inspector.getByRole('textbox', { name: 'Y', exact: true })
  await y.fill('270')
  await y.press('Enter')
  await x.fill('320')
  await x.press('Enter')
  await x.fill('480')
  await x.press('Enter')
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  await page.waitForFunction(input => input.value === '320', await x.elementHandle())
  await enter(explorer.getByRole('button', { name: 'Redo', exact: true }))
  await page.waitForFunction(input => input.value === '480', await x.elementHandle())
  await exerciseG1Camera(page, directory)
  await authorG1Motion(page, explorer, inspector, sourceComposition.id)
  const saved = await saveFolder(application, page, 'G1 Same Source')
  const [level] = saved.data.editorSession.gameWorkspace.present.levels
  assert.equal(level.id, initial.levels[0].id)
  assert.deepEqual(level.spawns, [])
  assert.deepEqual(level.camera2d, { ...initial.levels[0].camera2d, x: 640, y: 260, viewHeight: 300 })
  assert.equal(level.entities.length, 3)
  const [entity, marker, player] = level.entities
  assert.deepEqual(entity.components.map(component => component.type), ['visual2d', 'boxCollider2d'])
  assert.equal(entity.transform.x, 680)
  assert.equal(entity.transform.y, 270)
  assert.equal(marker.name, 'Off-frame marker')
  assert.equal(marker.transform.x, 160)
  assert.deepEqual([player.transform.x, player.transform.y], [590, 270])
  assert.equal(player.components.find(component => component.type === 'boxCollider2d').width, 32)
  return saved
}

/** Match the linked card and a visible animation accent in actual rendered pixels. */
async function verifyG1Visual(page, canvas) {
  await canvas.waitFor()
  await page.waitForFunction(element => {
    const { width, height } = element
    if (!width || !height) return false
    const { data } = element.getContext('2d').getImageData(0, 0, width, height)
    let card = false, accent = false
    for (let index = 0; index < data.length; index += 32) {
      const r = data[index], g = data[index + 1], b = data[index + 2]
      if (data[index + 3] !== 255) continue
      if (r === 20 && g === 34 && b === 59) card = true
      if ((r === 92 && g === 228 && b === 189) || (r === 187 && g === 155 && b === 255)) accent = true
      if (card && accent) return true
    }
    return false
  }, await canvas.elementHandle())
}

/** Export through the real viewport action and wait for native download completion. */
async function exportWebLevel(application, page, filename) {
  const action = page.getByRole('button', { name: 'Export Web Game…', exact: true })
  await page.waitForFunction(node => !node.disabled, await action.elementHandle())
  await application.evaluate(({ BrowserWindow }, path) => {
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path))
  }, filename)
  await enter(action)
  let issue
  for (let attempt = 0; attempt < 100; attempt++) {
    try { return unzipSync(await readFile(filename)) }
    catch (error) { issue = error }
    await delay(100)
  }
  throw new Error('The web game package did not finish downloading.', { cause: issue })
}

/** Run acceptance against the downloaded ZIP below a static loopback path. */
async function withWebGame(browser, files, errors, base, verify, contextOptions = {}) {
  const types = { 'index.html': 'text/html', 'game.js': 'text/javascript', 'game.json': 'application/json',
    'manifest.json': 'application/json', 'behavior.wasm': 'application/wasm' }
  const server = createServer((request, response) => {
    if (request.url === '/favicon.ico') { response.writeHead(204).end(); return }
    const file = request.url === base ? 'index.html' : request.url?.startsWith(base) && request.url.slice(base.length)
    if (!file || !Object.hasOwn(types, file) || !Object.hasOwn(files, file)) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': types[file] }).end(files[file])
  })
  const page = await browser.newPage({ viewport: { width: 1050, height: 750 }, ...contextOptions })
  page.on('pageerror', error => errors.push(error.message))
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
    await page.goto(`http://127.0.0.1:${server.address().port}${base}`)
    return await verify(page)
  } finally {
    await page.close()
    await new Promise(resolve => server.close(resolve))
  }
}

/** Verify linked G1 content and motion in the identical downloaded package. */
async function verifyG1WebPackage(browser, files, errors, gameName, levelName, directory) {
  await withWebGame(browser, files, errors, '/g1/saved-scene/', async page => {
    await verifyG1Player(page, gameName, levelName)
    await page.screenshot({ path: join(directory, 'web.png') })
  })
}

/** Assemble a temporary ARM64 shell and prove it embeds the exact web export. */
async function packageSmokeGame(files, name) {
  const extracted = join(fixture, `${name}-package`)
  await mkdir(extracted)
  await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(join(extracted, name), bytes)))
  const { packageGameMacApp } = await import('./build.mjs')
  const bundle = await packageGameMacApp(extracted, join(fixture, `${name}-app`))
  for (const [file, bytes] of Object.entries(files)) {
    assert.deepEqual(await readFile(join(bundle, 'Contents', 'Resources', 'game', file)), Buffer.from(bytes))
  }
  return bundle
}

/** Start the exported player with an authored display and linked visual. */
async function verifyG1Player(page, gameName, levelName) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), gameName)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  try { await canvas.waitFor() }
  catch (cause) { throw new Error(`G1 player did not open its saved level: ${await status.textContent()}`, { cause }) }
  assert.equal(await status.innerText(), levelName)
  assert.equal(await canvas.getAttribute('data-game-display'), 'fit')
  assert.equal(await page.getByRole('button', { name: 'Save checkpoint', exact: true }).isDisabled(), true)
  await verifyG1Visual(page, canvas)
  const markerPixels = await canvas.evaluate(element => {
    const { data } = element.getContext('2d').getImageData(0, 0, element.width, element.height)
    let matches = 0
    for (let index = 0; index < data.length; index += 4) {
      if (data[index] === 88 && data[index + 1] === 121 && data[index + 2] === 159 && data[index + 3] === 255) matches++
    }
    return matches
  })
  assert.ok(markerPixels < 5, 'The standalone frame must crop the off-frame wall color.')
  await verifyG1CanvasMotion(page, canvas)
}

/** The player starts left of center and stops exactly at camera center.
 * The rendered box center is measured against the actual canvas backing. */
async function verifyG1CanvasMotion(page, canvas) {
  const playerCenter = ({ element, min, max }) => {
    const { width, height } = element
    const { data } = element.getContext('2d').getImageData(0, 0, width, height)
    let left = width, right = -1
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] !== 134 || data[i + 1] !== 211 || data[i + 2] !== 255 || data[i + 3] !== 255) continue
      const x = i / 4 % width
      left = Math.min(left, x)
      right = Math.max(right, x)
    }
    const center = (left + right + 1) / (2 * width)
    return right >= left && center >= min && center <= max
  }
  const element = await canvas.elementHandle()
  await page.waitForFunction(playerCenter, { element, min: 0.19, max: 0.48 })
  await page.keyboard.down('ArrowRight')
  try { await page.waitForFunction(playerCenter, { element, min: 0.498, max: 0.502 }) }
  finally { await page.keyboard.up('ArrowRight') }
  await delay(80)
  assert.equal(await page.evaluate(playerCenter, { element, min: 0.498, max: 0.502 }), true)
}

const profileShapes = [
  { label: 'Rectangle', kind: 'rectangle', x: 255, width: 96, height: 64, color: '#e46a72' },
  { label: 'Ellipse', kind: 'ellipse', x: 405, width: 80, height: 56, color: '#53c794' },
  { label: 'Polygon', kind: 'polygon', x: 555, width: 64, height: 128 / Math.sqrt(3), color: '#b293f3' },
  { label: 'Line', kind: 'line', x: 705, width: 128, height: 6, color: '#ecb658' },
]

/** Read a portable snapshot without binding the trace to private React state. */
async function readProfileSource(application, page, name) {
  const data = await saveProject(application, page, join(fixture, `profile-${name}.chorono.json`))
  return data.editorSession.gameWorkspace
}

/** Return the visible menu opened from the Scene toolbar. */
async function openProfileMenu(page, viewport, name, keyboard = false) {
  const trigger = viewport.getByRole('button', { name, exact: true })
  if (keyboard) {
    const preceding = name === 'Create' ? 'Level Profile' : 'Export Web Game…'
    await viewport.getByRole('button', { name: preceding, exact: true }).focus()
    await tabTo(page, trigger)
    await verifyFocusedSceneControl(page, trigger, false)
    await page.keyboard.press('Enter')
  } else await trigger.click()
  const menu = page.getByRole('menu', { name: `${name} actions`, exact: true })
  await menu.waitFor()
  return menu
}

/** Match a named action exposed by the shared editor menu. */
function sceneMenuItem(menu, name) {
  return menu.getByRole('menuitem', { name, exact: true })
}

/** Drive a visible menu by its standard keyboard navigation and activation. */
async function chooseProfileMenuItem(page, item) {
  for (let step = 0; step < 8; step++) {
    if (await item.evaluate(node => node === node.ownerDocument.activeElement)) {
      await verifyFocusedSceneControl(page, item, false)
      await page.keyboard.press('Enter')
      return
    }
    await page.keyboard.press('ArrowDown')
  }
  assert.fail(`${item} could not be reached through the menu's arrow keys.`)
}

/** Assert that a single palette operation writes one Actor and its fitted collider. */
function verifySavedShape(actor, sample) {
  const [shape, box] = ['shape2d', 'boxCollider2d'].map(type => actor.components.find(component => component.type === type))
  assert.ok(shape?.id && box?.id && actor.id)
  assert.equal(shape.kind, sample.kind)
  assertScenePose(shape, { width: sample.width, height: sample.height })
  assertScenePose(box, { width: sample.width, height: sample.height })
  return { id: actor.id, shapeId: shape.id, colliderId: box.id, ...sample }
}

/** Sample real paint and measure CSS-projected centers in the native editor. */
async function verifyProfileCanvases(page, surface, projection) {
  for (const sample of profileShapes) {
    const canvas = surface.locator(`canvas[data-game-shape="${sample.kind}"]`)
    await canvas.waitFor()
    await page.waitForFunction(({ node, kind, color }) => {
      const { width, height } = node
      const context = node.getContext('2d')
      const [r, g, b, alpha] = context.getImageData(Math.floor(width / 2), Math.floor(height / 2), 1, 1).data
      if (alpha !== 255 || color !== '#' + [r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')) return false
      const cornerAlpha = context.getImageData(Math.floor(width * 0.06), Math.floor(height * 0.06), 1, 1).data[3]
      return cornerAlpha === (kind === 'ellipse' || kind === 'polygon' ? 0 : 255)
    }, { node: await canvas.elementHandle(), kind: sample.kind, color: sample.color })
  }
  const centers = await surface.locator('canvas[data-game-shape]').evaluateAll(nodes => Object.fromEntries(nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return [node.dataset.gameShape, { x: x + width / 2, y: y + height / 2 }]
  })))
  verifyProfileSlope(centers, projection)
  return centers
}

/** Along a constant world-Y row the expected screen slope is 0 or 1/2. */
function verifyProfileSlope(centers, projection) {
  const { rectangle, ellipse } = centers
  assert.ok(ellipse.x - rectangle.x > 5, 'The two source poses must remain visibly separated.')
  assertScenePose({ slope: (ellipse.y - rectangle.y) / (ellipse.x - rectangle.x) }, { slope: projection === '2.5d' ? 0.5 : 0 }, 0.02)
}

/** Use authoring controls to prove profile preview cancellation, atomic history and a portable source. */
async function authorProfileLevel(application, page, directory) {
  const title = 'Level Profile Smoke'
  const window = await application.browserWindow(page)
  await window.evaluate(browserWindow => browserWindow.setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, title, { landscapeProfile: true })
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const scene = viewport.locator('[data-game-viewport-view="scene"]')
  const read = name => readProfileSource(application, page, name)
  const undo = explorer.getByRole('button', { name: 'Undo', exact: true })
  const redo = explorer.getByRole('button', { name: 'Redo', exact: true })
  /** Return to the ordinary 100% viewport before measuring CSS positions. */
  const restoreWorkArea = async () => {
    await window.evaluate(browserWindow => {
      browserWindow.webContents.setZoomFactor(1)
      browserWindow.setContentSize(1280, 800)
    })
    await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  }
  await scene.and(viewport.locator('[data-game-level-profile="2d"]')).waitFor()

  for (const sample of profileShapes) {
    if (sample.kind === 'line') {
      await setWorkArea(application, page)
      const palette = await openProfileMenu(page, viewport, 'Create', true)
      await chooseProfileMenuItem(page, sceneMenuItem(palette, sample.label))
      await scene.locator('canvas[data-game-shape="line"]').waitFor()
      await restoreWorkArea()
    } else await sceneMenuItem(await openProfileMenu(page, viewport, 'Create'), sample.label).click()
    await editInspectorField(inspector, 'X', sample.x)
    await editInspectorField(inspector, 'Y', 270)
    await selectComponent(inspector, '2D shape')
    await inspector.getByLabel('Shape color', { exact: true }).fill(sample.color)
  }
  const authored = await read('shapes')
  const [level] = authored.present.levels
  assert.equal(level.entities.length, profileShapes.length)
  const actors = level.entities.map((actor, index) => {
    const sample = profileShapes[index]
    assertScenePose(actor.transform, { x: sample.x, y: 270 })
    assert.equal(actor.components.find(component => component.type === 'shape2d').color, sample.color)
    const commandIndex = authored.past.findIndex(source => source?.levels[0]?.entities.some(item => item.id === actor.id))
    assert.ok(commandIndex > 0, `The ${sample.label} must have a single creation snapshot.`)
    assert.ok(!authored.past[commandIndex - 1]?.levels[0]?.entities.some(item => item.id === actor.id))
    verifySavedShape(authored.past[commandIndex].levels[0].entities[index], sample)
    return verifySavedShape(actor, sample)
  })
  await enter(undo)
  const undoneDrawing = await read('undo-color')
  assert.equal(undoneDrawing.present.levels[0].entities[3].components.find(component => component.type === 'shape2d').color, '#5d9bea')
  await enter(redo)
  assert.deepEqual(await read('redo-color'), authored)

  await dismissSceneSmokeToasts(page)
  const firstMenu = await openProfileMenu(page, viewport, 'Level Profile')
  const three = sceneMenuItem(firstMenu, /^3D\b/)
  assert.equal(await three.isDisabled(), true)
  assert.match(await three.getAttribute('title'), /rendering and physics/i)
  await captureSceneToolWindow(application, page, directory, '01-2d-profile-menu.png')
  const planarCenters = await verifyProfileCanvases(page, scene, '2d')
  await sceneMenuItem(firstMenu, '2.5D').click()
  const confirmation = page.getByRole('dialog', { name: 'Change Level Profile', exact: true })
  await confirmation.waitFor()
  await scene.and(viewport.locator('[data-game-level-profile="2.5d"]')).waitFor()
  const candidateCenters = await verifyProfileCanvases(page, scene, '2.5d')
  await captureSceneToolWindow(application, page, directory, '02-profile-candidate.png')
  await enter(confirmation.getByRole('button', { name: 'Cancel', exact: true }))
  await confirmation.waitFor({ state: 'hidden' })
  await scene.and(viewport.locator('[data-game-level-profile="2d"]')).waitFor()
  await verifyFocusedSceneControl(page, viewport.getByRole('button', { name: 'Level Profile', exact: true }), false)
  assert.deepEqual(await read('cancelled'), authored)

  await dismissSceneSmokeToasts(page)
  await setWorkArea(application, page)
  /** Reach the same profile preview entirely through the compact viewport toolbar. */
  const previewFromKeyboard = async () => {
    const compactMenu = await openProfileMenu(page, viewport, 'Level Profile', true)
    await chooseProfileMenuItem(page, sceneMenuItem(compactMenu, '2.5D'))
    await confirmation.waitFor()
  }
  await previewFromKeyboard()
  await page.keyboard.press('Escape')
  await confirmation.waitFor({ state: 'hidden' })
  await scene.and(viewport.locator('[data-game-level-profile="2d"]')).waitFor()
  await verifyFocusedSceneControl(page, viewport.getByRole('button', { name: 'Level Profile', exact: true }), false)
  await previewFromKeyboard()
  const apply = confirmation.getByRole('button', { name: 'Apply', exact: true })
  await tabTo(page, apply)
  await verifyFocusedSceneControl(page, apply)
  await captureSceneToolWindow(application, page, directory, '03-profile-keyboard-200.png')
  await page.keyboard.press('Enter')
  await confirmation.waitFor({ state: 'hidden' })
  await scene.and(viewport.locator('[data-game-level-profile="2.5d"]')).waitFor()
  await restoreWorkArea()

  const changed = await read('applied')
  assert.deepEqual(changed.present.levels[0], { ...level, profile: '2.5d' })
  assert.equal(changed.past.length, authored.past.length + 1)
  assert.deepEqual(changed.past.at(-1), authored.present)
  await enter(undo)
  assert.deepEqual((await read('undo')).present, authored.present)
  await enter(redo)
  assert.deepEqual(await read('redo'), changed)

  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  const defaultProfile = settings.getByRole('combobox', { name: 'Default level profile', exact: true })
  await defaultProfile.selectOption('2.5d')
  assert.equal(await defaultProfile.locator('option[value="3d"]').isDisabled(), true)
  await enter(settings.getByRole('button', { name: 'Apply', exact: true }))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await enter(settings.getByRole('button', { name: 'Cancel', exact: true }))
  await settings.waitFor({ state: 'hidden' })
  await enter(explorer.getByRole('button', { name: 'Create level', exact: true }))
  const createLevel = page.getByRole('dialog', { name: 'New level', exact: true })
  await createLevel.getByRole('textbox', { name: 'Level name', exact: true }).fill('Inherited Profile')
  await enter(createLevel.getByRole('button', { name: 'Create level', exact: true }))
  const withNewLevel = (await read('new-level')).present
  assert.equal(withNewLevel.games[0].settings.defaultLevelProfile, '2.5d')
  assert.deepEqual(withNewLevel.levels[0], changed.present.levels[0])
  assert.equal(withNewLevel.levels[1].profile, '2.5d')
  await enter(explorer.getByRole('button', { name: level.name, exact: true }))
  await dismissSceneSmokeToasts(page)
  await captureSceneToolWindow(application, page, directory, '04-saved-scene-25d.png')
  const saved = await saveFolder(application, page, title)
  return { saved, evidence: { levelId: level.id, actors, planarCenters, candidateCenters, compactZoom: 2, cancelledWithoutHistory: true } }
}

/** The standalone player must paint all four source colors at the authored 2.5D projection. */
async function verifyProfilePlayer(page, gameName, levelName, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), gameName)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.waitForFunction(({ node, name }) => node.textContent?.trim() === name,
    { node: await status.elementHandle(), name: levelName })
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  assert.equal(await canvas.getAttribute('data-game-level-profile'), '2.5d')
  const evidence = await page.waitForFunction(({ node, samples }) => {
    const byColor = new Map(samples.map(({ kind, color }) => [Number.parseInt(color.slice(1), 16), { kind, count: 0, x: 0, y: 0 }]))
    const { width, height } = node
    const { data } = node.getContext('2d').getImageData(0, 0, width, height)
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] !== 255) continue
      const match = byColor.get((data[index] << 16) | (data[index + 1] << 8) | data[index + 2])
      if (!match) continue
      match.count++
      match.x += (index / 4) % width
      match.y += Math.floor(index / 4 / width)
    }
    if ([...byColor.values()].some(pixel => pixel.count < 5)) return false
    return Object.fromEntries([...byColor.values()].map(({ kind, x, y, count }) => [kind, { x: x / count, y: y / count, count }]))
  }, { node: await canvas.elementHandle(), samples: profileShapes })
  const centers = await evidence.jsonValue()
  verifyProfileSlope(centers, '2.5d')
  await page.screenshot({ path: screenshot })
  return centers
}

/** Reopen in a fresh native profile and prove the authored projection drives Preview and Play. */
async function verifyProfileReopen(application, page, folder, expected, directory) {
  const window = await application.browserWindow(page)
  await window.evaluate(browserWindow => browserWindow.setContentSize(1280, 800))
  await chooseNativeFolder(application, folder)
  const picker = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await enter(picker.getByRole('button', { name: 'Open Project Folder…', exact: true }))
  await picker.waitFor({ state: 'hidden' })
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  assert.deepEqual(await readProfileSource(application, page, 'reopened'), expected)

  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const views = viewport.getByRole('group', { name: 'Game viewport views', exact: true })
  const scene = viewport.locator('[data-game-viewport-view="scene"][data-game-level-profile="2.5d"]')
  const runtime = viewport.locator('[data-game-viewport-view="preview"][data-game-level-profile="2.5d"]')
  const reopenedCenters = await verifyProfileCanvases(page, scene, '2.5d')
  await selectSceneProjection(page, workspace, '2d')
  const localOverrideCenters = await verifyProfileCanvases(page, scene, '2d')
  await enter(views.getByRole('button', { name: 'Game Preview', exact: true }))
  const previewCenters = await verifyProfileCanvases(page, runtime, '2.5d')
  const transport = viewport.getByRole('group', { name: 'Game preview controls', exact: true })
  const status = viewport.getByLabel('Game preview status')
  const play = transport.getByRole('button', { name: 'Play Game', exact: true })
  await enter(play)
  await status.getByText('Running instance', { exact: true }).waitFor()
  const playCenters = await verifyProfileCanvases(page, runtime, '2.5d')
  await dismissSceneSmokeToasts(page)
  await captureSceneToolWindow(application, page, directory, '05-reopened-play-25d.png')
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  await page.waitForFunction(node => node === node.ownerDocument.activeElement, await play.elementHandle())
  await enter(views.getByRole('button', { name: 'Scene', exact: true }))
  assert.deepEqual(await readProfileSource(application, page, 'after-play'), expected)
  await dismissSceneSmokeToasts(page)
  await captureSceneToolWindow(application, page, directory, '06-local-view-2d.png')
  return { reopenedCenters, localOverrideCenters, previewCenters, playCenters }
}

const collisionBarrier = 'Collision barrier'
const collisionDefinition = 'Collision source'
const collisionBox = { width: 144, height: 84 }
const collisionSensor = { width: 224, height: 128, priority: 7 }

/** Address the visible collision controls for the currently selected Actor. */
async function openCollisionEditor(page, inspector) {
  await enter(inspector.getByRole('button', { name: 'Edit Collision', exact: true }))
  const dialog = page.getByRole('dialog', { name: 'Collision Editor', exact: true })
  await dialog.waitFor()
  return dialog
}

/** Use the registered numeric controls and verify the resulting local dimensions. */
async function collisionFields(page, dialog, fields, change = false) {
  for (const [key, value] of Object.entries(fields)) {
    const label = key[0].toUpperCase() + key.slice(1)
    if (change) await editInspectorField(dialog, label, value)
    await componentNumber(page, dialog, label, value)
  }
}

/** Close the Collision Editor through its explicit transaction controls. */
async function closeCollisionEditor(dialog, action) {
  await enter(dialog.getByRole('button', { name: action, exact: true }))
  await dialog.waitFor({ state: 'hidden' })
}

/** Compare reported XY extents with independent center-minus-half-size expectations. */
async function verifyCollisionOverlay(dialog, layer, shape, size) {
  const overlay = dialog.locator(`[data-game-collision-shape="${shape}"][data-layer="${layer}"]`)
  await overlay.waitFor()
  const pose = await overlay.evaluate(node => Object.fromEntries(
    ['localWidth', 'localHeight', 'worldX', 'worldY', 'worldWidth', 'worldHeight'].map(key => [key, Number(node.dataset[key])]),
  ))
  assertScenePose(pose, { localWidth: size.width, localHeight: size.height, worldWidth: size.width, worldHeight: size.height,
    worldX: 520 - size.width / 2, worldY: 270 - size.height / 2 })
}

/** Exercise the read-only sweep through the draft shapes before they reach Play. */
async function verifyCollisionSweep(dialog, outcome, text, exits) {
  await enter(dialog.getByRole('button', { name: 'Test Sweep', exact: true }))
  const result = dialog.getByRole('status', { name: 'Sweep result', exact: true })
  await result.getByText(text, { exact: true }).waitFor()
  assert.equal(await result.getAttribute('data-sweep-status'), outcome)
  assert.equal(await result.getAttribute('data-sensor-enters'), '1')
  assert.equal(await result.getAttribute('data-sensor-exits'), String(exits))
  return text
}

/** Open a reusable source and verify scoped writes reach the correct instances. */
async function exerciseLinkedCollision(application, page, directory, { workspace, inspector, explorer, read }) {
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  const card = await createLibraryDefinition(page, library, collisionDefinition)
  await card.press('Space')
  const place = library.getByRole('group', { name: 'Selected asset actions', exact: true })
    .getByRole('button', { name: 'Place in level', exact: true })
  for (const [name, y] of [['Linked A', 80], ['Linked B', 430]]) {
    await enter(place)
    await editInspectorField(inspector, 'Object name', name)
    await editInspectorField(inspector, 'X', 300)
    await editInspectorField(inspector, 'Y', y)
  }
  /** Select one stable scene Actor without changing the shared Library source selection. */
  const select = name => enter(explorer.getByRole('button', { name, exact: true }))
  await select('Linked A')
  let dialog = await openCollisionEditor(page, inspector)
  const scope = dialog.getByRole('combobox', { name: 'Scope', exact: true })
  assert.equal(await scope.inputValue(), 'instance')
  assert.equal(await scope.locator('option[value="definition"]').isDisabled(), false)
  await scope.selectOption('definition')
  await dialog.getByRole('combobox', { name: 'Add Shape', exact: true }).selectOption('boxCollider2d')
  await enter(dialog.getByRole('button', { name: 'Box', exact: true }))
  await collisionFields(page, dialog, { width: 90, height: 50 }, true)
  await closeCollisionEditor(dialog, 'Apply')
  const before = await read('linked-before')
  const [definition] = before.present.definitions
  assert.equal(definition.components[0].type, 'boxCollider2d')

  dialog = await openCollisionEditor(page, inspector)
  await scope.selectOption('instance')
  await collisionFields(page, dialog, { width: 90, height: 50 })
  await collisionFields(page, dialog, { width: 134 }, true)
  assert.equal(await scope.isDisabled(), true)
  await closeCollisionEditor(dialog, 'Apply')
  const local = await read('linked-instance')
  const actorA = local.present.levels[0].entities.find(actor => actor.name === 'Linked A')
  const actorB = local.present.levels[0].entities.find(actor => actor.name === 'Linked B')
  assert.deepEqual(local.present.definitions, before.present.definitions)
  assert.equal(actorA.definitionId, definition.id)
  assert.equal(actorB.definitionId, definition.id)
  assert.deepEqual(actorA.componentFieldOverrides, [{ field: 'boxCollider2d.width', value: 134 }])
  assert.deepEqual(actorA.components, [])
  assert.deepEqual(actorB.componentFieldOverrides ?? [], [])

  await dismissSceneSmokeToasts(page)
  dialog = await openCollisionEditor(page, inspector)
  await scope.selectOption('definition')
  await collisionFields(page, dialog, { width: 90, height: 50 })
  await collisionFields(page, dialog, { width: 112, height: 56 }, true)
  await captureSceneToolWindow(application, page, directory, '04-definition-scope.png')
  await closeCollisionEditor(dialog, 'Apply')
  const shared = await read('linked-definition')
  assert.equal(shared.past.length, local.past.length + 1)
  assert.deepEqual(shared.past.at(-1), local.present)
  assert.deepEqual(shared.present.levels, local.present.levels)
  const next = shared.present.definitions.find(item => item.id === definition.id)
  assert.deepEqual(next, { ...definition, revision: definition.revision + 1,
    components: [{ ...definition.components[0], width: 112, height: 56 }] })

  for (const [actor, width] of [[actorA.name, 134], [actorB.name, 112]]) {
    await select(actor)
    dialog = await openCollisionEditor(page, inspector)
    await scope.selectOption('instance')
    await collisionFields(page, dialog, { width, height: 56 })
    await closeCollisionEditor(dialog, 'Cancel')
  }
  return { definitionId: definition.id, linkedActorIds: [actorA.id, actorB.id], definitionRevision: next.revision,
    localInstanceWidth: 134, sharedDefinitionSize: { width: 112, height: 56 } }
}

/** Use real fixed-tick movement against the edited box, then leave its wider Sensor. */
async function verifyCollisionPlay(application, page, directory, { viewport, inspector, read }) {
  const before = await read('before-play')
  await dismissSceneSmokeToasts(page)
  const transport = viewport.getByRole('group', { name: 'Game preview controls', exact: true })
  const play = transport.getByRole('button', { name: 'Play Game', exact: true })
  const status = viewport.getByLabel('Game preview status')
  await enter(play)
  await status.getByText('Running instance', { exact: true }).waitFor()
  const editing = inspector.getByRole('button', { name: 'Edit Collision', exact: true })
  assert.ok(!await editing.count() || await editing.isDisabled(), 'Play must lock source collision editing.')
  const player = viewport.locator('[data-game-viewport-view="preview"] [data-player="true"]')
  const node = await player.elementHandle()
  const expectedX = 520 - collisionBox.width / 2 - 16
  await page.keyboard.down('ArrowRight')
  let entered
  try {
    const line = status.getByText(/^enter Collision barrier · tick \d+$/)
    await line.waitFor()
    entered = await line.textContent()
    await page.waitForFunction(({ node, expectedX }) => Math.abs(Number.parseFloat(node.style.left) - expectedX) < 0.001,
      { node, expectedX })
    await captureSceneToolWindow(application, page, directory, '05-play-box-and-sensor.png')
    assertScenePose({ x: Number.parseFloat(await player.evaluate(node => node.style.left)) }, { x: expectedX }, 0.001)
  } finally { await page.keyboard.up('ArrowRight') }
  await page.keyboard.down('ArrowLeft')
  let exited
  try {
    const line = status.getByText(/^exit Collision barrier · tick \d+$/)
    await line.waitFor()
    exited = await line.textContent()
  } finally { await page.keyboard.up('ArrowLeft') }
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  await page.waitForFunction(node => node === node.ownerDocument.activeElement, await play.elementHandle())
  assert.deepEqual(await read('after-play'), before)
  return { playerStopX: expectedX, sensorEnter: entered, sensorExit: exited, playPreservedHistory: true }
}

/** Author collision through native controls and compare verified source snapshots. */
async function exerciseCollisionEditor(application, page, directory) {
  const title = 'Collision Editor Smoke'
  const window = await application.browserWindow(page)
  /** Make the full Game side docks available after checking accessibility at 200%. */
  const wide = async () => {
    await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1280, 800) })
    await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  }
  await wide()
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, title, { landscapeProfile: true })
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const viewport = workspace.getByRole('region', { name: 'Game viewport', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  /** Read one portable snapshot through File → Save Scene JSON. */
  const read = async name => (await saveProject(application, page, join(fixture, `collision-${name}.chorono.json`))).editorSession.gameWorkspace
  assert.deepEqual((await read('blank-setup')).present.levels[0].entities, [])
  await dismissSceneSmokeToasts(page)
  await enter(explorer.getByRole('button', { name: 'Add player', exact: true }))
  await editInspectorField(inspector, 'X', 250)
  let dialog = await openCollisionEditor(page, inspector)
  await dialog.getByText('Player-controlled bodies use Box colliders.', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Remove', exact: true }).isDisabled(), true)
  assert.equal(await dialog.getByRole('button', { name: 'Test Sweep', exact: true }).isDisabled(), true)
  await closeCollisionEditor(dialog, 'Cancel')
  await sceneMenuItem(await openProfileMenu(page, viewport, 'Create'), 'Rectangle').click()
  await editInspectorField(inspector, 'Object name', collisionBarrier)
  await editInspectorField(inspector, 'X', 520)
  const initial = await read('initial')
  const barrier = initial.present.levels[0].entities.find(actor => actor.name === collisionBarrier)
  const initialBox = barrier.components.find(component => component.type === 'boxCollider2d')
  await dismissSceneSmokeToasts(page)
  dialog = await openCollisionEditor(page, inspector)
  const box = dialog.getByRole('button', { name: 'Box', exact: true })
  const sensor = dialog.getByRole('button', { name: 'Sensor', exact: true })
  assert.equal(await dialog.getByRole('combobox', { name: 'Scope', exact: true }).locator('option[value="definition"]').isDisabled(), true)
  await enter(box)
  await collisionFields(page, dialog, { width: 96, height: 64 })
  await collisionFields(page, dialog, collisionBox, true)
  await verifyCollisionOverlay(dialog, 'saved', 'box', { width: 96, height: 64 })
  await verifyCollisionOverlay(dialog, 'draft', 'box', collisionBox)
  const fit = dialog.getByRole('button', { name: 'Fit to Bounds', exact: true })
  await enter(fit)
  await dialog.getByRole('group', { name: 'Fit candidate', exact: true }).getByText(/96 × 64 design units/).waitFor()
  await dialog.locator('[data-game-collision-shape="box"][data-layer="draft"][data-fit="true"]').waitFor()
  await collisionFields(page, dialog, collisionBox)
  await verifyCollisionOverlay(dialog, 'draft', 'box', { width: 96, height: 64 })
  await captureSceneToolWindow(application, page, directory, '01-fit-candidate.png')
  await enter(dialog.getByRole('button', { name: 'Discard Fit', exact: true }))
  await verifyCollisionOverlay(dialog, 'draft', 'box', collisionBox)
  await enter(fit)
  await enter(dialog.getByRole('button', { name: 'Use Fit', exact: true }))
  await collisionFields(page, dialog, { width: 96, height: 64 })
  await closeCollisionEditor(dialog, 'Cancel')
  assert.deepEqual(await read('cancelled-fit'), initial)
  dialog = await openCollisionEditor(page, inspector)
  await closeCollisionEditor(dialog, 'Apply')
  assert.deepEqual(await read('pristine-apply'), initial)

  await dismissSceneSmokeToasts(page)
  dialog = await openCollisionEditor(page, inspector)
  await enter(box)
  await collisionFields(page, dialog, collisionBox, true)
  const invalidWidth = dialog.getByRole('textbox', { name: 'Width', exact: true })
  await invalidWidth.fill('-')
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await verifyFocusedSceneControl(page, invalidWidth)
  assert.equal(await invalidWidth.getAttribute('aria-invalid'), 'true')
  await verifyCollisionOverlay(dialog, 'draft', 'box', collisionBox)
  await editInspectorField(dialog, 'Width', collisionBox.width)
  assert.equal(await invalidWidth.getAttribute('aria-invalid'), 'false')
  await dialog.getByRole('combobox', { name: 'Add Shape', exact: true }).selectOption('trigger2d')
  await enter(sensor)
  await collisionFields(page, dialog, collisionSensor, true)
  const showSaved = dialog.getByRole('checkbox', { name: 'Show saved', exact: true })
  await showSaved.uncheck()
  await dialog.locator('[data-game-collision-shape="box"][data-layer="saved"]').waitFor({ state: 'detached' })
  await verifyCollisionOverlay(dialog, 'draft', 'box', collisionBox)
  await verifyCollisionOverlay(dialog, 'draft', 'sensor', collisionSensor)
  await showSaved.check()
  await verifyCollisionOverlay(dialog, 'saved', 'box', { width: 96, height: 64 })
  const draftBox = dialog.locator('[data-game-collision-shape="box"][data-layer="draft"]')
  await draftBox.click()
  assert.equal(await draftBox.getAttribute('data-selected'), 'true')
  assert.equal(await box.getAttribute('aria-pressed'), 'true')
  await enter(sensor)
  const blockedSweep = await verifyCollisionSweep(dialog, 'blocked', 'Blocked by Box · Sensor enter', 0)
  await captureSceneToolWindow(application, page, directory, '02-box-and-sensor.png')
  await closeCollisionEditor(dialog, 'Apply')
  const applied = await read('apply')
  const afterBarrier = applied.present.levels[0].entities.find(actor => actor.id === barrier.id)
  const afterBox = afterBarrier.components.find(component => component.type === 'boxCollider2d')
  const afterSensor = afterBarrier.components.find(component => component.type === 'trigger2d')
  assert.equal(afterBarrier.id, barrier.id)
  assert.deepEqual(afterBox, { ...initialBox, ...collisionBox })
  assert.ok(afterSensor.id && afterSensor.id !== afterBox.id)
  assert.deepEqual(afterSensor, { id: afterSensor.id, type: 'trigger2d', ...collisionSensor })
  assert.equal(applied.past.length, initial.past.length + 1)
  assert.deepEqual(applied.past.at(-1), initial.present)
  dialog = await openCollisionEditor(page, inspector)
  await enter(box)
  await enter(dialog.getByRole('button', { name: 'Remove', exact: true }))
  const sensorSweep = await verifyCollisionSweep(dialog, 'clear', 'Path clear · Sensor enter → Sensor exit', 1)
  await closeCollisionEditor(dialog, 'Cancel')
  assert.deepEqual(await read('cancel-removal'), applied)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  assert.deepEqual((await read('undo')).present, initial.present)
  await enter(explorer.getByRole('button', { name: 'Redo', exact: true }))
  assert.deepEqual(await read('redo'), applied)

  await dismissSceneSmokeToasts(page)
  await enter(explorer.getByRole('button', { name: collisionBarrier, exact: true }))
  await setWorkArea(application, page)
  await showGamePanel(page, 'Game Inspector', inspector)
  dialog = await openCollisionEditor(page, inspector)
  const scope = dialog.getByRole('combobox', { name: 'Scope', exact: true })
  assert.equal(await scope.inputValue(), 'instance')
  assert.equal(await scope.isEnabled(), true)
  await verifyFocusedSceneControl(page, scope)
  const width = dialog.getByRole('textbox', { name: 'Width', exact: true })
  await tabTo(page, width)
  await verifyFocusedSceneControl(page, width)
  await collisionFields(page, dialog, { width: 160 }, true)
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
  await tabTo(page, cancel)
  await verifyFocusedSceneControl(page, cancel)
  await captureSceneToolWindow(application, page, directory, '03-collision-keyboard-200.png')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const collisionButton = inspector.getByRole('button', { name: 'Edit Collision', exact: true })
  await page.waitForFunction(node => node === node.ownerDocument.activeElement, await collisionButton.elementHandle())
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  await verifyFocusedSceneControl(page, scope)
  await collisionFields(page, dialog, { width: collisionBox.width })
  await tabTo(page, width)
  await verifyFocusedSceneControl(page, width)
  const compactWidth = 164
  await page.keyboard.press('Meta+a')
  await page.keyboard.insertText(String(compactWidth))
  await page.keyboard.press('Enter')
  await collisionFields(page, dialog, { width: compactWidth })
  const compactApply = dialog.getByRole('button', { name: 'Apply', exact: true })
  await tabTo(page, compactApply)
  await verifyFocusedSceneControl(page, compactApply)
  await captureSceneToolWindow(application, page, directory, '03b-collision-keyboard-apply-200.png')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await wide()
  const compactSaved = await read('compact-apply')
  const compactBarrier = compactSaved.present.levels[0].entities.find(actor => actor.id === barrier.id)
  assert.deepEqual(compactBarrier.components.find(component => component.type === 'boxCollider2d'), { ...afterBox, width: compactWidth })
  assert.equal(compactSaved.past.length, applied.past.length + 1)
  assert.deepEqual(compactSaved.past.at(-1), applied.present)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  const compactUndo = await read('compact-undo')
  assert.deepEqual(compactUndo.present, applied.present)
  assert.deepEqual(compactUndo.past, applied.past)
  assert.deepEqual(compactUndo.future, [compactSaved.present])

  const definitionAudit = await exerciseLinkedCollision(application, page, directory, { workspace, inspector, explorer, read })
  await enter(explorer.getByRole('button', { name: collisionBarrier, exact: true }))
  const playAudit = await verifyCollisionPlay(application, page, directory, { viewport, inspector, read })
  await dismissSceneSmokeToasts(page)
  const saved = await saveFolder(application, page, title)
  return { saved, expected: saved.data.editorSession.gameWorkspace, evidence: { actorId: barrier.id, box: afterBox, sensor: afterSensor,
    blockedSweep, sensorSweep, compactZoom: 2, atomicApplyAndUndo: true, candidateCancelPreservedHistory: true,
    invalidDraftStayedOpen: true, pristineApplyPreservedHistory: true,
    compactScopeFocused: true, compactEscapeRestoredInspectorFocus: true, compactKeyboardAppliedWidth: compactWidth, compactApplyUndidOnce: true,
    ...definitionAudit, ...playAudit } }
}

/** Inspect the edited shapes in the actual dialog of a clean reopened project. */
async function verifyReopenedCollision(application, page) {
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  await showGamePanel(page, 'Game Explorer', explorer)
  await enter(explorer.getByRole('button', { name: collisionBarrier, exact: true }))
  await showGamePanel(page, 'Game Inspector', inspector)
  const dialog = await openCollisionEditor(page, inspector)
  await enter(dialog.getByRole('button', { name: 'Box', exact: true }))
  await collisionFields(page, dialog, collisionBox)
  await enter(dialog.getByRole('button', { name: 'Sensor', exact: true }))
  await collisionFields(page, dialog, collisionSensor)
}

const workshopDefinition = 'Door assembly fixture'
const workshopParts = [
  { name: 'Frame', x: 24, kind: 'rectangle', width: 8, height: 94, color: '#c18354' },
  { name: 'Leaf', x: 50, kind: 'rectangle', width: 40, height: 64, color: '#497e6a' },
  { name: 'Handle', x: 12, parent: 'Leaf', kind: 'ellipse', width: 10, height: 10, color: '#ffc25b' },
]
const workshopRoots = [{ name: 'Door West', x: 260 }, { name: 'Door East', x: 640 }]
const workshopFrameX = 16
const workshopOverrideX = 18

/** Open the dedicated workbench for the Object Definition selected in Inspector. */
async function openObjectWorkshop(page, inspector) {
  await enter(inspector.getByRole('button', { name: 'Open Object Workshop', exact: true }))
  const dialog = page.getByRole('dialog', { name: 'Object Workshop', exact: true })
  await dialog.waitFor()
  return dialog
}

/** Find a workshop screen control without reaching into its implementation. */
function workshopTab(dialog, name) {
  return dialog.getByRole('tab', { name, exact: true }).or(dialog.getByRole('button', { name, exact: true }))
}

/** Read one pictured preview anchor and compare it with independently known geometry. */
async function verifyWorkshopPreview(dialog, name, expected) {
  const anchor = dialog.locator(name === 'Hinge' ? '[data-workshop-preview-hinge]'
    : `[data-workshop-preview-member][data-member-name="${name}"]`)
  await anchor.waitFor()
  const pose = await anchor.evaluate(node => ({ x: Number(node.dataset.worldX), y: Number(node.dataset.worldY) }))
  assertScenePose(pose, expected, 0.002)
  return pose
}

/** Set one hinge through Parameters, then measure Closed and Ajar in Construction. */
async function previewWorkshopHinge(dialog) {
  await enter(workshopTab(dialog, 'Parameters'))
  await dialog.getByRole('combobox', { name: 'Hinge Member', exact: true }).selectOption({ label: 'Leaf' })
  await editInspectorField(dialog, 'Pivot X', -20)
  await editInspectorField(dialog, 'Pivot Y', 0)
  await editInspectorField(dialog, 'Open Angle', 90)
  await enter(dialog.getByRole('button', { name: 'Preview Setup', exact: true }))
  const pose = dialog.getByRole('combobox', { name: 'Initial Pose', exact: true })
  await pose.selectOption({ label: 'Closed' })
  const hinge = await verifyWorkshopPreview(dialog, 'Hinge', { x: 30, y: 0 })
  await verifyWorkshopPreview(dialog, 'Leaf', { x: 50, y: 0 })
  const closedHandle = await verifyWorkshopPreview(dialog, 'Handle', { x: 62, y: 0 })
  await pose.selectOption({ label: 'Ajar' })
  await verifyWorkshopPreview(dialog, 'Hinge', hinge)
  await verifyWorkshopPreview(dialog, 'Frame', { x: 24, y: 0 })
  const leaf = await verifyWorkshopPreview(dialog, 'Leaf', { x: 30 + 20 / Math.SQRT2, y: 20 / Math.SQRT2 })
  const ajarHandle = await verifyWorkshopPreview(dialog, 'Handle', { x: 30 + 32 / Math.SQRT2, y: 32 / Math.SQRT2 })
  const stage = dialog.locator('[data-workshop-preview-angle]')
  assert.equal(Number(await stage.getAttribute('data-workshop-preview-angle')), 45)
  return { hinge, leaf, closedHandle, ajarHandle }
}

/** Build a member with its own visual and parent through the visible Structure form. */
async function addWorkshopPart(dialog, part) {
  await dialog.getByRole('textbox', { name: 'Member name', exact: true }).fill(part.name)
  await enter(dialog.getByRole('button', { name: 'Add Member', exact: true }))
  await enter(dialog.getByRole('button', { name: part.name, exact: true }))
  if (part.parent) await dialog.getByRole('combobox', { name: 'Parent', exact: true }).selectOption({ label: part.parent })
  await editInspectorField(dialog, 'Local X', part.x)
  await dialog.getByRole('combobox', { name: 'Source', exact: true }).selectOption('shape2d')
  await dialog.getByRole('combobox', { name: 'Shape', exact: true }).selectOption(part.kind)
  await editInspectorField(dialog, 'Shape width', part.width)
  await editInspectorField(dialog, 'Shape height', part.height)
  const color = dialog.getByLabel('Shape color', { exact: true })
  await color.fill(part.color)
  await color.blur()
}

/** Index a linked root's materialized members by their reusable source part. */
function workshopInstance(level, definition, name) {
  const root = level.entities.find(actor => actor.name === name)
  assert.ok(root?.id)
  assert.equal(root.definitionId, definition.id)
  const children = level.entities.filter(actor => actor.assemblyMember?.rootId === root.id)
  assert.equal(children.length, 3)
  const parts = Object.fromEntries(definition.assembly.members.map(member => {
    const child = children.find(actor => actor.assemblyMember?.memberId === member.id)
    assert.equal(child?.name, member.name)
    return [member.name, child]
  }))
  assert.equal(parts.Frame.parentId, root.id)
  assert.equal(parts.Leaf.parentId, root.id)
  assert.equal(parts.Handle.parentId, parts.Leaf.id)
  const box = parts.Frame.components.find(component => component.type === 'boxCollider2d')
  assert.ok(box, `${name} must materialize its Frame collider.`)
  assertScenePose(box, { width: 8, height: 94 })
  for (const part of [parts.Leaf, parts.Handle]) assert.ok(!part.components.some(component => component.type === 'boxCollider2d'))
  return { root, parts }
}

/** The two placed doors share source IDs and keep independent instance IDs and a local edit. */
async function exerciseWorkshopInstances(application, page, directory, { inspector, explorer, library, card, read }) {
  await enter(inspector.getByRole('button', { name: /^Back to scene(?: instance)?$/ }))
  await card.press('Space')
  const place = library.getByRole('group', { name: 'Selected asset actions', exact: true })
    .getByRole('button', { name: 'Place in level', exact: true })
  for (const root of workshopRoots) {
    await enter(place)
    await editInspectorField(inspector, 'Object name', root.name)
    await editInspectorField(inspector, 'X', root.x)
  }
  const original = await read('placed')
  const [definition] = original.present.definitions
  const [level] = original.present.levels
  assert.equal(level.entities.length, 8)
  const instances = workshopRoots.map(({ name }) => workshopInstance(level, definition, name))
  assert.equal(new Set(level.entities.map(actor => actor.id)).size, 8)
  for (const { parts } of instances) {
    assertScenePose(parts.Frame.transform, { x: 24, y: 0, rotation: 0 })
    assertScenePose(parts.Leaf.transform, { x: 30 + 20 / Math.SQRT2, y: 20 / Math.SQRT2, rotation: 45 })
    assertScenePose(parts.Handle.transform, { x: 12, y: 0, rotation: 0 })
  }
  await enter(explorer.locator(`[data-game-actor-row="${instances[1].parts.Handle.id}"]`))
  await editInspectorField(inspector, 'X', workshopOverrideX)
  const before = await read('instance-override')
  assert.deepEqual(before.present.definitions, original.present.definitions)
  assert.equal(before.present.levels[0].entities.find(actor => actor.id === instances[1].parts.Handle.id).transform.x, workshopOverrideX)

  await enter(card)
  await dismissSceneSmokeToasts(page)
  const dialog = await openObjectWorkshop(page, inspector)
  await enter(workshopTab(dialog, 'Structure'))
  await enter(dialog.getByRole('button', { name: 'Frame', exact: true }))
  await editInspectorField(dialog, 'Local X', workshopFrameX)
  await enter(dialog.getByRole('button', { name: 'Apply', exact: true }))
  await dialog.waitFor({ state: 'hidden' })
  await enter(inspector.getByRole('button', { name: /^Back to scene(?: instance)?$/ }))
  const updated = await read('updated-source')
  const [updatedDefinition] = updated.present.definitions
  const [updatedLevel] = updated.present.levels
  assert.equal(updatedDefinition.revision, definition.revision + 1)
  assert.deepEqual(updatedDefinition.assembly.members.map(member => member.id), definition.assembly.members.map(member => member.id))
  assert.deepEqual(updatedLevel.entities.map(actor => actor.id).sort(), level.entities.map(actor => actor.id).sort())
  const updatedInstances = workshopRoots.map(({ name }) => workshopInstance(updatedLevel, updatedDefinition, name))
  for (const [index, { root, parts }] of updatedInstances.entries()) {
    assert.deepEqual(root.transform, instances[index].root.transform)
    assert.deepEqual(parts.Frame.transform, { ...instances[index].parts.Frame.transform, x: workshopFrameX })
    assert.equal(parts.Handle.transform.x, index === 0 ? 12 : workshopOverrideX)
  }
  assert.equal(updated.past.length, before.past.length + 1)
  assert.deepEqual(updated.past.at(-1), before.present)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  assert.deepEqual((await read('undo')).present, before.present)
  await enter(explorer.getByRole('button', { name: 'Redo', exact: true }))
  assert.deepEqual(await read('redo'), updated)
  await dismissSceneSmokeToasts(page)
  await captureSceneToolWindow(application, page, directory, '05-linked-assemblies.png')
  return { updated, definitionId: definition.id, definitionRevision: updatedDefinition.revision,
    instanceIds: updatedInstances.map(({ root, parts }) => ({ root: root.id, members: Object.values(parts).map(child => child.id) })) }
}

/** Build the fixture in the application, testing that private setup becomes one Game command. */
async function authorObjectWorkshop(application, page, directory) {
  const title = 'Object Workshop Smoke'
  const window = await application.browserWindow(page)
  /** Restore the full workbench after the compact keyboard checks. */
  const wide = async () => {
    await window.evaluate(native => { native.webContents.setZoomFactor(1); native.setContentSize(1280, 800) })
    await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  }
  await wide()
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, title, { landscapeProfile: true })
  const workspace = page.getByRole('region', { name: 'Game workspace', exact: true })
  const library = workspace.getByRole('region', { name: 'Content Library', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  /** Export a portable source snapshot through the existing user command. */
  const read = async name => (await saveProject(application, page, join(fixture, `workshop-${name}.chorono.json`))).editorSession.gameWorkspace
  const card = await createLibraryDefinition(page, library, workshopDefinition)
  await enter(card)
  const empty = await read('empty')
  assert.deepEqual(empty.present.levels[0].entities, [])
  assert.equal(empty.present.definitions[0].assembly, undefined)
  await dismissSceneSmokeToasts(page)
  let dialog = await openObjectWorkshop(page, inspector)
  await enter(workshopTab(dialog, 'Structure'))
  await captureSceneToolWindow(application, page, directory, '01-empty-workshop.png')
  for (const part of workshopParts) await addWorkshopPart(dialog, part)
  await enter(dialog.getByRole('button', { name: 'Frame', exact: true }))
  await enter(dialog.getByRole('button', { name: 'Add Box', exact: true }))
  await componentNumber(page, dialog, 'Collider width', 8)
  await componentNumber(page, dialog, 'Collider height', 94)
  await enter(dialog.getByRole('button', { name: 'Colliders', exact: true }))
  const collider = dialog.locator('[data-collider="boxCollider2d"]')
  await collider.waitFor()
  assert.equal(await collider.count(), 1)
  const colliderOverlay = await collider.evaluate(node => Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, Number(node.getAttribute(key))])))
  assertScenePose(colliderOverlay, { x: 20, y: -47, width: 8, height: 94 })
  await captureSceneToolWindow(application, page, directory, '02-structure.png')
  await enter(dialog.getByRole('button', { name: 'Apply', exact: true }))
  await dialog.waitFor({ state: 'hidden' })
  const structure = await read('structure')
  const [definition] = structure.present.definitions
  const [frame, leaf, handle] = definition.assembly.members
  assert.equal(definition.revision, empty.present.definitions[0].revision + 1)
  assert.equal(definition.assembly.version, 1)
  assert.deepEqual(definition.assembly.members.map(part => part.name), workshopParts.map(part => part.name))
  assert.equal(handle.parentId, leaf.id)
  assert.equal(frame.parentId, undefined)
  assert.equal(leaf.parentId, undefined)
  const sourceBox = frame.components.find(component => component.type === 'boxCollider2d')
  assert.ok(sourceBox?.id)
  assertScenePose(sourceBox, { width: 8, height: 94 })
  for (const [index, part] of definition.assembly.members.entries()) {
    const { x, kind, width, height, color } = workshopParts[index]
    assertScenePose(part.transform, { x, y: 0, rotation: 0 })
    const component = part.components.find(component => component.type === 'shape2d')
    assert.deepEqual(component, { id: component.id, type: 'shape2d', kind, width, height, color })
  }

  await dismissSceneSmokeToasts(page)
  dialog = await openObjectWorkshop(page, inspector)
  const preview = await previewWorkshopHinge(dialog)
  await captureSceneToolWindow(application, page, directory, '03-ajar-preview.png')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await read('cancelled-construction'), structure)

  await dismissSceneSmokeToasts(page)
  await setWorkArea(application, page)
  await showGamePanel(page, 'Game Inspector', inspector)
  dialog = await openObjectWorkshop(page, inspector)
  await previewWorkshopHinge(dialog)
  const apply = dialog.getByRole('button', { name: 'Apply', exact: true })
  await tabTo(page, apply)
  await verifyFocusedSceneControl(page, apply)
  await captureSceneToolWindow(application, page, directory, '04-workshop-keyboard-apply-200.png')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await wide()
  const constructed = await read('constructed')
  assert.deepEqual(constructed.present.definitions[0], { ...definition, revision: definition.revision + 1,
    assembly: { ...definition.assembly, hinge: { memberId: leaf.id, pivot: { x: -20, y: 0 }, angleDegrees: 90, initialPose: 'ajar' } } })
  assert.equal(constructed.past.length, structure.past.length + 1)
  assert.deepEqual(constructed.past.at(-1), structure.present)

  const { updated, ...instances } = await exerciseWorkshopInstances(application, page, directory, { inspector, explorer, library, card, read })
  const saved = await saveFolder(application, page, title)
  assert.deepEqual(saved.data.editorSession.gameWorkspace, updated)
  return { saved, evidence: { ...instances, memberIds: [frame.id, leaf.id, handle.id], pivot: { x: -20, y: 0 }, preview, colliderOverlay,
    expectedMemberShapes: workshopParts, expectedWorldArtwork: workshopPaintTargets(),
    expectedRootBackdropPoints: workshopRoots.map(({ name, x }) => ({ name, x, y: 270 })),
    compactZoom: 2, constructionCancelPreservedHistory: true, keyboardApplyOneRevision: true, localHandleOverrideX: workshopOverrideX } }
}

/** Verify authoring, one-step input Undo, and TypeScript diagnostics in the real editor. */
async function authorActorParameters(application, page, directory) {
  const name = 'Actor Parameters Smoke'
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1280, 800))
  const notes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, name, { landscapeProfile: true })
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(library.getByRole('button', { name: 'Add', exact: true }))
  await enter(page.getByRole('menuitem', { name: 'Setup Flow', exact: true }))
  const createFlow = page.getByRole('dialog', { name: 'New setup flow', exact: true })
  const flowName = createFlow.getByRole('textbox', { name: 'Setup flow name', exact: true })
  await flowName.fill('Deck Recipe')
  await flowName.press('Enter')
  const recipe = page.getByRole('dialog', { name: 'Setup Flow', exact: true })
  await addWorkshopPart(recipe, { name: 'Deck', x: 0, kind: 'rectangle', width: 96, height: 32, color: '#5d9bea' })
  await editInspectorField(recipe, 'Local Y', 96)
  await addWorkshopPart(recipe, { name: 'Trim', x: 0, kind: 'rectangle', width: 48, height: 10, color: '#ffc678', parent: 'Deck' })
  await enter(workshopTab(recipe, 'Parameters'))
  await enter(recipe.getByRole('button', { name: 'Add Parameter', exact: true }))
  await editInspectorField(recipe, 'Parameter name', 'Span')
  await recipe.getByRole('combobox', { name: 'Unit', exact: true }).selectOption('design units')
  await editInspectorField(recipe, 'Default value', 96)
  await componentNumber(page, recipe, 'Default value', 96)
  await enter(workshopTab(recipe, 'Construction'))
  const flow = recipe.getByRole('group', { name: 'Setup Flow', exact: true })
  await flow.getByRole('combobox', { name: 'Input parameter' }).selectOption({ label: 'Span' })
  await flow.getByRole('combobox', { name: 'Target member' }).selectOption({ label: 'Deck' })
  for (const field of ['shape2d.width', 'boxCollider2d.width', 'trigger2d.width', 'transform.y']) {
    await flow.getByRole('combobox', { name: 'Target field' }).selectOption(field)
    await enter(flow.getByRole('button', { name: 'Add Setup Binding', exact: true }))
  }
  await enter(recipe.getByRole('button', { name: 'Apply', exact: true }))
  await recipe.waitFor({ state: 'hidden' })
  const card = await createLibraryDefinition(page, library, 'Test Platform')
  await enter(card)
  const workshop = await openObjectWorkshop(page, inspector)
  await enter(workshopTab(workshop, 'Parameters'))
  await enter(workshop.getByRole('button', { name: 'Add Parameter', exact: true }))
  await editInspectorField(workshop, 'Parameter name', 'Width')
  await workshop.getByRole('combobox', { name: 'Unit', exact: true }).selectOption('design units')
  await editInspectorField(workshop, 'Default value', 96)
  await componentNumber(page, workshop, 'Default value', 96)
  await captureGameWindow(application, page, directory, '01-parameters.png')
  await enter(workshopTab(workshop, 'Construction'))
  await workshop.getByRole('combobox', { name: 'Setup Flow asset', exact: true }).selectOption({ label: 'Deck Recipe' })
  await workshop.getByRole('combobox', { name: 'Setup input Span', exact: true }).selectOption({ label: 'Width' })
  await workshop.getByText('2 generated members', { exact: true }).waitFor()
  await captureGameWindow(application, page, directory, '02-construction.png')
  await enter(workshop.getByRole('button', { name: 'Apply', exact: true }))
  await workshop.waitFor({ state: 'hidden' })
  await enter(inspector.getByRole('button', { name: /^Back to scene/ }))
  await card.press('Space')
  const place = library.getByRole('button', { name: 'Place in level', exact: true })
  await enter(place)
  await editInspectorField(inspector, 'Object name', 'Platform A')
  await editInspectorField(inspector, 'X', 100)
  await editInspectorField(inspector, 'Y', 100)
  const input = inspector.getByRole('combobox', { name: 'Width input', exact: true })
  const value = inspector.getByLabel('Width resolved value', { exact: true })
  await input.selectOption('local')
  await editInspectorField(inspector, 'Width value', 100)
  assert.equal(await value.innerText(), '100 design units')
  await card.press('Space')
  await enter(place)
  await editInspectorField(inspector, 'Object name', 'Platform B')
  await editInspectorField(inspector, 'X', 320)
  await input.selectOption({ label: 'Platform A · Width' })
  assert.equal(await value.innerText(), '100 design units')
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  assert.equal(await value.innerText(), '96 design units')
  await enter(explorer.getByRole('button', { name: 'Redo', exact: true }))
  assert.equal(await value.innerText(), '100 design units')
  await captureGameWindow(application, page, directory, '03-bound-inspector.png')
  await enter(explorer.getByRole('button', { name: 'Platform A', exact: true }))
  await enter(inspector.getByRole('button', { name: 'New Behavior', exact: true }))
  const visual = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  await enter(visual.getByRole('button', { name: 'Add Parameter Value', exact: true }))
  await visual.getByRole('combobox', { name: 'Actor parameter', exact: true }).selectOption({ label: 'Width' })
  const pin = visual.getByRole('button', { name: 'Connect Parameter Value Value output', exact: true })
  assert.equal(await pin.getAttribute('data-pin-type'), 'distance')
  await enter(visual.getByRole('button', { name: 'Add Compare Values', exact: true }))
  for (const side of ['Left', 'Right']) {
    await enter(pin)
    await enter(visual.getByRole('button', { name: `Connect to Compare Values ${side} input`, exact: true }))
  }
  assert.equal(await visual.locator('[data-game-behavior-data-wire]').count(), 2)
  await captureGameWindow(application, page, directory, '04-typed-output.png')
  await enter(visual.getByRole('button', { name: 'Close Visual Code', exact: true }))
  await enter(library.getByRole('button', { name: 'Add', exact: true }))
  await enter(page.getByRole('menuitem', { name: 'Code Component', exact: true }))
  const create = page.getByRole('dialog', { name: 'New code component', exact: true })
  const codeName = create.getByRole('textbox')
  await codeName.fill('Width Logic')
  await codeName.press('Enter')
  const code = page.getByRole('dialog', { name: 'Code Component', exact: true })
  const text = code.getByRole('textbox', { name: 'TypeScript source', exact: true })
  await text.fill('function onInteract() { while (true) {} }')
  await enter(code.getByRole('button', { name: 'Validate', exact: true }))
  await code.getByRole('alert').filter({ hasText: /^1:/ }).waitFor()
  await text.fill('function onEnter() { if (game.parameter("span") >= 100) { game.pauseGame(); } }')
  await enter(code.getByRole('button', { name: 'Apply', exact: true }))
  await code.getByRole('status').filter({ hasText: 'Compiled and saved' }).waitFor()
  await captureGameWindow(application, page, directory, '05-code-component.png')
  await enter(code.getByRole('button', { name: 'Close Code Component', exact: true }))
  await enter(explorer.getByRole('button', { name: 'Platform A', exact: true }))
  await inspector.getByRole('combobox', { name: 'Graph or Code Component', exact: true }).selectOption({ label: 'Width Logic · Code Component' })
  await inspector.getByRole('combobox', { name: 'Code input span', exact: true }).selectOption({ label: 'Width' })
  await enter(explorer.getByRole('button', { name: 'Add player', exact: true }))
  await editInspectorField(inspector, 'X', 100)
  await editInspectorField(inspector, 'Y', 100)
  const saved = await saveFolder(application, page, name)
  const source = saved.data.editorSession.gameWorkspace.present
  const [definition] = source.definitions
  const [level] = source.levels
  const first = level.entities.find(actor => actor.name === 'Platform A')
  const second = level.entities.find(actor => actor.name === 'Platform B')
  const parameterId = definition.parameters.fields[0].id
  assert.deepEqual(first.parameterInputs, [{ id: parameterId, kind: 'value', value: 100 }])
  assert.deepEqual(second.parameterInputs, [{ id: parameterId, kind: 'source', source: { actorId: first.id, kind: 'parameter', parameterId } }])
  assert.deepEqual(level.behaviors[0].parameterBindings, [{ id: 'span', parameterId }])
  const [recipeSource] = source.setupFlows
  assert.equal(definition.setupFlow.flowId, recipeSource.id)
  assert.equal(recipeSource.parameters.setup.length, 4)
  assert.equal(level.entities.filter(actor => actor.assemblyMember).length, 4)
  return saved
}

/** Locate each expected painted center using the authored fixture and standard 45° geometry. */
function workshopPaintTargets() {
  return workshopRoots.flatMap(({ name, x }, index) => {
    const handleOffset = (20 + (index ? workshopOverrideX : 12)) / Math.SQRT2
    const poses = [
      { x: x + workshopFrameX, y: 270, rotation: 0 },
      { x: x + 30 + 20 / Math.SQRT2, y: 270 + 20 / Math.SQRT2, rotation: 45 },
      { x: x + 30 + handleOffset, y: 270 + handleOffset, rotation: 45 },
    ]
    return poses.map((pose, index) => ({ ...pose, root: name, part: workshopParts[index].name, color: workshopParts[index].color }))
  })
}

/** Measure real artwork and CSS poses in both normal Scene and Play. */
async function verifyWorkshopNativePaint(page, viewport, view, level) {
  const surface = viewport.locator(`[data-game-viewport-view="${view}"]`)
  const targets = workshopPaintTargets()
  const samples = await page.waitForFunction(({ node, count }) => {
    const shapes = [...node.querySelectorAll('canvas[data-game-shape]')]
    if (shapes.length !== count) return false
    const pixels = shapes.map(canvas => {
      const actor = canvas.closest('[data-player]')
      const [r, g, b, a] = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data
      const rotation = Number(canvas.parentElement.style.transform.match(/rotate\(([-.\d]+)deg\)/)?.[1])
      const collider = [...actor.children].find(node => node.getAttribute('aria-hidden') === 'true' && node.style.width && node.style.height)
      return { color: '#' + [r, g, b].map(value => value.toString(16).padStart(2, '0')).join(''), a,
        x: Number.parseFloat(actor.style.left), y: Number.parseFloat(actor.style.top), rotation,
        collider: collider && { width: Number.parseFloat(collider.style.width), height: Number.parseFloat(collider.style.height) } }
    })
    return pixels.every(pixel => pixel.a === 255) && pixels
  }, { node: await surface.elementHandle(), count: targets.length })
  const centers = await samples.jsonValue()
  for (const part of workshopParts) {
    const actual = centers.filter(sample => sample.color === part.color).sort((a, b) => a.x - b.x)
    const expected = targets.filter(sample => sample.part === part.name).sort((a, b) => a.x - b.x)
    assert.equal(actual.length, expected.length, `Both ${part.name} visuals must be painted.`)
    for (const [index, { x, y, rotation }] of expected.entries()) {
      assertScenePose(actual[index], { x, y, rotation }, 0.002)
      if (view === 'scene') assert.deepEqual(actual[index].collider, part.name === 'Frame' ? { width: 8, height: 94 } : undefined)
    }
  }
  for (const { name } of workshopRoots) {
    const root = level.entities.find(actor => actor.name === name)
    assert.ok(root?.id)
    if (view === 'scene') await surface.getByRole('button', { name: `Select ${name}`, exact: true }).waitFor()
    else assert.equal(await surface.locator(`[data-game-fallback-actor="${root.id}"]`).count(), 0, `${name} must not ship a structural root marker.`)
  }
  return centers
}

/** Reopen the ordinary native project and play the same hierarchy without mutating it. */
async function verifyWorkshopReopen(application, page, folder, expected, directory) {
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1280, 800))
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  await chooseNativeFolder(application, folder)
  const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
  await center.waitFor({ state: 'hidden' })
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  const roundtrip = await saveProject(application, page, join(fixture, 'workshop-reopened.chorono.json'))
  assert.deepEqual(roundtrip.editorSession.gameWorkspace, expected)
  await dismissSceneSmokeToasts(page)
  const [level] = expected.present.levels
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const scene = await verifyWorkshopNativePaint(page, viewport, 'scene', level)
  await captureSceneToolWindow(application, page, directory, '06-native-reopen-scene.png')
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  await enter(library.getByRole('navigation', { name: 'Content Library sources', exact: true }).getByRole('button', { name: 'GameObjects', exact: true }))
  const card = library.getByRole('button', { name: `${workshopDefinition} Object definition`, exact: true })
  await enter(card)
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  const workshop = await openObjectWorkshop(page, inspector)
  await enter(workshopTab(workshop, 'Construction'))
  assert.equal(await workshop.getByRole('combobox', { name: 'Initial Pose', exact: true }).inputValue(), 'ajar')
  await componentNumber(page, workshop, 'Open Angle', 90)
  await verifyWorkshopPreview(workshop, 'Frame', { x: workshopFrameX, y: 0 })
  await verifyWorkshopPreview(workshop, 'Hinge', { x: 30, y: 0 })
  await captureSceneToolWindow(application, page, directory, '06b-native-reopen-workshop.png')
  await enter(workshop.getByRole('button', { name: 'Cancel', exact: true }))
  await workshop.waitFor({ state: 'hidden' })
  await enter(inspector.getByRole('button', { name: /^Back to scene(?: instance)?$/ }))
  await page.waitForFunction(node => node === node.ownerDocument.activeElement, await card.elementHandle())
  const views = viewport.getByRole('group', { name: 'Game viewport views', exact: true })
  await enter(views.getByRole('button', { name: 'Game Preview', exact: true }))
  const preview = await verifyWorkshopNativePaint(page, viewport, 'preview', level)
  const transport = viewport.getByRole('group', { name: 'Game preview controls', exact: true })
  const play = transport.getByRole('button', { name: 'Play Game', exact: true })
  const status = viewport.getByLabel('Game preview status')
  await enter(play)
  await status.getByText('Running instance', { exact: true }).waitFor()
  const running = await verifyWorkshopNativePaint(page, viewport, 'preview', level)
  await captureSceneToolWindow(application, page, directory, '07-native-play.png')
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
  await page.waitForFunction(node => node === node.ownerDocument.activeElement, await play.elementHandle())
  const afterPlay = await saveProject(application, page, join(fixture, 'workshop-after-play.chorono.json'))
  assert.deepEqual(afterPlay.editorSession.gameWorkspace, expected)
  return { nativeSceneCenters: scene, nativePreviewCenters: preview, nativePlayCenters: running,
    structuralRootsHiddenInPreviewAndPlay: true, freshProfileReopen: true, playPreservedHistory: true }
}

/** Sample the exported scene in the actual Web or macOS player at known world positions. */
async function verifyWorkshopPlayer(page, game, level, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), game.name)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.waitForFunction(({ node, name }) => node.textContent?.trim() === name,
    { node: await status.elementHandle(), name: level.name })
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  const centers = workshopPaintTargets()
  const targets = [
    ...centers.flatMap(pose => pose.part === 'Leaf' ? [pose, { ...pose, part: 'Leaf rotated edge', x: pose.x + 24 }] : [pose]),
    ...workshopRoots.map(({ name, x }) => ({ root: name, part: 'Structural root background', x, y: 270 })),
  ]
  const measured = await page.waitForFunction(({ node, targets }) => {
    const { width, height } = node
    const viewScale = Math.min(width / 960, height / 540)
    const paint = node.getContext('2d')
    const [bgR, bgG, bgB, bgA] = paint.getImageData(Math.floor(width / 2), Math.floor(height / 2), 1, 1).data
    const background = '#' + [bgR, bgG, bgB].map(value => value.toString(16).padStart(2, '0')).join('')
    if (bgA !== 255) return false
    const result = targets.map(({ x, y, color, root, part }) => {
      const px = Math.floor(width / 2 + (x - 480) * viewScale)
      const py = Math.floor(height / 2 + (y - 270) * viewScale)
      const [r, g, b, a] = paint.getImageData(px, py, 1, 1).data
      const shown = '#' + [r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')
      return { ok: shown === (color ?? background) && a === 255, color: shown, root, part, px, py }
    })
    return result.every(pixel => pixel.ok) && result
  }, { node: await canvas.elementHandle(), targets })
  await page.screenshot({ path: screenshot })
  return measured.jsonValue()
}

const visualCodeHint = 'Open the workshop gate.'

/** Author a blank Library source in the selected folder and reopen the same workbench. */
async function verifyVisualCodeLibrary(application, page, directory, before) {
  const title = 'Reusable gate behavior'
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const sources = library.getByRole('navigation', { name: 'Content Library sources', exact: true })
  await enter(sources.getByRole('button', { name: 'GameObjects', exact: true }))
  await enter(library.getByRole('group', { name: 'Content Library actions', exact: true }).getByRole('button', { name: 'Add', exact: true }))
  await enter(page.getByRole('menuitem', { name: 'Behavior Graph', exact: true }))
  const editor = page.getByRole('dialog', { name: 'New behavior graph', exact: true })
  const name = editor.getByRole('textbox', { name: 'Behavior graph name', exact: true })
  await name.fill(title)
  await name.press('Enter')
  const workbench = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  await workbench.getByText(`${title} · 0 Actor bindings`, { exact: true }).waitFor()
  await enter(workbench.getByRole('button', { name: 'Close Visual Code', exact: true }))
  await workbench.waitFor({ state: 'hidden' })
  const card = library.getByRole('button', { name: `${title} Behavior Graph`, exact: true })
  await page.waitForFunction(button => button.ownerDocument.activeElement === button, await card.elementHandle())
  await enter(card)
  await workbench.getByText('Add a node from the palette, then connect an event.', { exact: true }).waitFor()
  await captureSceneToolWindow(application, page, directory, '05-library-source.png')
  await enter(workbench.getByRole('button', { name: 'Close Visual Code', exact: true }))
  await workbench.waitFor({ state: 'hidden' })

  const after = (await saveProject(application, page, join(fixture, 'code-library-source.chorono.json'))).editorSession.gameWorkspace
  const [graph] = after.present.behaviorGraphs
  assert.deepEqual(graph, { id: graph.id, name: title, version: 1, entries: {}, nodes: [] })
  assert.equal(after.present.libraryFolders[`behavior/${graph.id}`], 'game/game-objects')
  assert.deepEqual(after.present.levels, before.present.levels)
  assert.equal(after.past.length, before.past.length + 1)
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  await card.waitFor({ state: 'hidden' })
  return { id: graph.id, folder: 'game/game-objects', actorBindings: 0, focusedCardOnClose: true }
}

/** Author a v1 graph through normal editor controls and run the saved source. */
async function authorVisualCode(application, page, directory) {
  const title = 'Visual Code Smoke'
  const native = await application.browserWindow(page)
  /** Return to a full view without touching the graph's zoom. */
  const wide = async () => {
    await native.evaluate(window => { window.webContents.setZoomFactor(1); window.setContentSize(1280, 800) })
    await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
  }
  await wide()
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
  await enter(page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
  await runGameSetup(page, title, { landscapeProfile: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await enter(explorer.getByRole('button', { name: 'Add player', exact: true }))
  await editInspectorField(inspector, 'X', 160)
  await enter(explorer.getByRole('button', { name: 'Add empty object', exact: true }))
  await editInspectorField(inspector, 'Object name', 'Gate control')
  await editInspectorField(inspector, 'X', 160)
  const beforeGraph = (await saveProject(application, page, join(fixture, 'code-before.chorono.json'))).editorSession.gameWorkspace
  const [baseLevel] = beforeGraph.present.levels
  const [player, gate] = baseLevel.entities
  assert.equal(gate.name, 'Gate control')
  assert.equal(gate.components.length, 0)
  assert.notEqual(player.id, gate.id)
  assert.deepEqual([player.transform.x, player.transform.y], [gate.transform.x, gate.transform.y])
  assert.ok(!beforeGraph.present.behaviorGraphs?.length)
  const library = await verifyVisualCodeLibrary(application, page, directory, beforeGraph)
  await dismissSceneSmokeToasts(page)
  await enter(explorer.getByRole('button', { name: 'Gate control', exact: true }))
  await enter(inspector.getByRole('button', { name: 'New Behavior', exact: true }))
  const dialog = page.getByRole('dialog', { name: 'Visual Code', exact: true })
  await dialog.waitFor()
  await dialog.getByText('Add a node from the palette, then connect an event.', { exact: true }).waitFor()
  await enter(dialog.getByRole('button', { name: 'Add Show hint', exact: true }))
  await editInspectorField(dialog, 'Text', visualCodeHint)
  await enter(dialog.getByRole('button', { name: 'Add Toggle dial', exact: true }))

  /** Switch dock configurations with the source workbench closed and reopen
   * the same authored graph from its Actor in the new layout. */
  const reopenAt = async resize => {
    await enter(dialog.getByRole('button', { name: 'Close Visual Code', exact: true }))
    await dialog.waitFor({ state: 'hidden' })
    await resize()
    await showGamePanel(page, 'Game Inspector', inspector)
    await enter(inspector.getByRole('button', { name: 'Open Visual Code', exact: true }))
    await dialog.waitFor()
  }
  await reopenAt(() => setWorkArea(application, page))
  await dialog.getByRole('searchbox', { name: 'Search nodes' }).focus()
  const event = dialog.getByRole('button', { name: 'Connect On Interact', exact: true })
  const hintInput = dialog.getByRole('button', { name: 'Connect to Show hint', exact: true })
  await tabTo(page, event)
  await page.keyboard.press('Enter')
  await tabTo(page, hintInput)
  await verifyFocusedSceneControl(page, hintInput, false)
  const focusedPin = await hintInput.boundingBox()
  assert.ok(focusedPin && focusedPin.width >= 12 && focusedPin.height >= 14, 'The focused pin remains readable in the compact viewport.')
  await page.keyboard.press('Enter')
  assert.equal(await dialog.locator('[data-game-behavior-wire]').count(), 1)
  await captureSceneToolWindow(application, page, directory, '02-keyboard-wire-200.png')

  await reopenAt(wide)
  await enter(dialog.getByRole('button', { name: 'Fit Graph', exact: true }))
  const output = dialog.getByRole('button', { name: 'Connect Show hint Next', exact: true })
  const dialInput = dialog.getByRole('button', { name: 'Connect to Toggle dial', exact: true })
  const from = await output.boundingBox(), to = await dialInput.boundingBox()
  assert.ok(from && to)
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  try { await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 }) }
  finally { await page.mouse.up() }
  await page.waitForFunction(node => node.querySelectorAll('[data-game-behavior-wire]').length === 2, await dialog.elementHandle())
  await enter(dialog.getByRole('button', { name: 'Fit Graph', exact: true }))
  await enter(dialog.getByRole('button', { name: 'Show hint', exact: true }))
  assert.equal(await dialog.getByRole('textbox', { name: 'Text', exact: true }).inputValue(), visualCodeHint)
  await enter(dialog.getByRole('button', { name: 'Validate', exact: true }))
  await dialog.getByText('IR v1 · 2 instructions · 1 connected event', { exact: true }).waitFor()
  await dialog.getByText('Graph and 1 binding validated.', { exact: true }).waitFor()
  await captureSceneToolWindow(application, page, directory, '01-visual-code.png')
  await enter(dialog.getByRole('button', { name: 'Close Visual Code', exact: true }))
  await dialog.waitFor({ state: 'hidden' })
  const reopenedButton = inspector.getByRole('button', { name: 'Open Visual Code', exact: true })
  await page.waitForFunction(button => button.ownerDocument.activeElement === button, await reopenedButton.elementHandle())

  /** Read a portable snapshot without publishing a Game source command. */
  const read = async name => (await saveProject(application, page, join(fixture, `code-${name}.chorono.json`))).editorSession.gameWorkspace
  const expected = await read('authored')
  const [graph] = expected.present.behaviorGraphs
  const [hint, dial] = graph.nodes
  const [boundLevel] = expected.present.levels
  const [binding] = boundLevel.behaviors
  assert.deepEqual(graph.entries, { interact: hint.id })
  assert.equal(hint.next, dial.id)
  assert.equal(hint.text, visualCodeHint)
  assert.equal(dial.type, 'toggleSwitch')
  assert.equal(binding.graphId, graph.id)
  const afterCreate = expected.past[beforeGraph.past.length + 1]
  assert.deepEqual(afterCreate.behaviorGraphs[0], { ...graph, nodes: [], entries: {} })
  assert.equal(afterCreate.levels[0].behaviors[0].entityId, binding.entityId)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
  const undone = await read('undo')
  assert.equal(undone.present.behaviorGraphs[0].nodes[0].next, undefined)
  assert.equal(undone.present.behaviorGraphs[0].entries.interact, hint.id)
  await enter(explorer.getByRole('button', { name: 'Redo', exact: true }))
  assert.deepEqual(await read('redo'), expected)
  const saved = await saveFolder(application, page, title)
  assert.deepEqual(saved.data.editorSession.gameWorkspace, expected)
  return { saved, expected, graphId: graph.id, hint, dial, actorId: binding.entityId, library,
    focusedPin: { width: focusedPin.width, height: focusedPin.height } }
}

/** Run an authored effect from the real Player's Interact edge. */
async function verifyVisualCodePlay(application, page, directory) {
  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const transport = viewport.getByRole('group', { name: 'Game preview controls' })
  const status = viewport.getByLabel('Game preview status')
  await enter(transport.getByRole('button', { name: 'Play Game', exact: true }))
  await status.getByText('Running instance', { exact: true }).waitFor()
  await status.getByText('Target Gate control', { exact: true }).waitFor()
  await page.keyboard.press('e')
  await viewport.getByRole('status').filter({ hasText: visualCodeHint }).waitFor()
  await captureSceneToolWindow(application, page, directory, '03-authored-graph-play.png')
  await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
  await status.getByText('Editing', { exact: true }).waitFor()
}

/** Run the same authored hint through either packaged player host. */
async function verifyVisualCodePlayer(page, levelName, screenshot) {
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: levelName }).waitFor()
  await page.keyboard.press('e')
  await status.filter({ hasText: visualCodeHint }).waitFor()
  assert.equal(await status.innerText(), visualCodeHint)
  await page.screenshot({ path: screenshot })
}

let application, browser, activePage
const errors = []
try {
  let page
  if (target === 'editor-web') {
    const url = new URL(app)
    if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:') throw new Error('Use a local editor build for this smoke.')
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.addInitScript(() => { window.choronoDesktop = true })
    await page.goto(url.href, { timeout: 90_000 })
    page.setDefaultTimeout(20_000)
    page.on('pageerror', error => errors.push(error.message))
  } else if (!standaloneExport) {
    application = await launchPackaged(join(fixture, 'original-profile'))
    page = await editorPage(application, errors)
  }
  activePage = page
  if (standaloneExport) {
    const workshop = target === 'workshop-player'
    const directory = await mkdtemp(join(screenshots, workshop ? 'object-workshop-player-' : 'scene-profile-player-'))
    const files = unzipSync(await readFile(resolve(app)))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.deepEqual(Object.keys(files).sort(), [...(manifest.behavior ? ['behavior.wasm'] : []),
      'game.js', 'game.json', 'index.html', 'manifest.json'])
    const game = content.project.games.find(game => game.id === content.id)
    const [entry] = content.project.levels
    assert.ok(game)
    assert.equal(entry.id, content.entryLevelId)
    assert.equal(entry.profile, workshop ? '2d' : '2.5d')
    const bundle = await packageSmokeGame(files, target)
    application = await launchPackaged(join(fixture, `${target}-native`), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const nativeCenters = workshop ? await verifyWorkshopPlayer(player, game, entry, join(directory, 'macos-workshop.png'))
      : await verifyProfilePlayer(player, game.name, entry.name, join(directory, 'macos-25d.png'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ gameId: content.id, levelId: entry.id,
      profile: entry.profile, byteIdenticalWebResources: true, nativeCenters,
      ...(workshop && { expectedWorldArtwork: workshopPaintTargets() }),
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity,
      behaviorWasmIntegrity: manifest.behavior?.wasmIntegrity }, null, 2) + '\n')
    console.log(`Standalone macOS ARM64 ${workshop ? 'Object Workshop' : '2.5D'} rendering verified against the exact Web export: ${directory}`)
  } else if (target === 'editor-ik-targets' || target === 'editor-ik-chains') {
    const multiChain = target === 'editor-ik-chains'
    const name = multiChain ? 'ik-chains' : 'ik-targets'
    const directory = await mkdtemp(join(screenshots, `${name}-`))
    const author = multiChain ? authorIKChains : authorIKTargets
    await author({ application, page, fixture, directory, enter, chooseCommand, editField: editInspectorField, capture: captureGameWindow })
    const files = await exportWebLevel(application, page, join(directory, `${name}.chorono-game.zip`))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.equal(manifest.behavior.registryVersion, 11)
    const program = content.behaviorPrograms.find(program => program.id === 'station-flow')
    if (multiChain) {
      assert.match(program.instructions[program.entries.interact].chainId, /^arm-upper$/)
      const controller = content.project.levels[0].entities.find(actor => actor.id === 'courier').components
        .find(component => component.type === 'ikController2d')
      assert.deepEqual(controller.bindings.map(binding => binding.chain.upperId).sort(), ['arm-upper', 'leg-upper'])
    } else assert.deepEqual(program.instructions[program.entries.interact].target, { kind: 'world', point: { x: 127, y: 130 } })
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    await withWebGame(browser, files, errors, `/ik/${name}/`, player => verifyIKTargetsPlayer(player, join(directory, 'ik-web.png'), multiChain))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, name)
    application = await launchPackaged(join(fixture, 'ik-native-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    await verifyIKTargetsPlayer(player, join(directory, 'ik-macos.png'), multiChain)
    console.log(`General IK targets, Visual Code and rendered arm/leg poses verified: ${directory}`)
  } else if (target === 'editor-ik') {
    await verifyIKEditor({ application, page, fixture, screenshots, editField: editInspectorField, chooseCommand, saveProject })
  } else if (target === 'editor-composition-import') {
    await verifyCompositionImport({ application, page, fixture, screenshots, setupGame: runGameSetup,
      editField: editInspectorField, chooseCommand, saveProject })
  } else if (target === 'editor-reimport') {
    await exerciseReimportAndRelink(application, page)
  } else if (target === 'editor-linked-model') {
    const { files, litPixels } = await exerciseLinkedModel(application, page)
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    await withWebGame(browser, files, errors, '/linked-model/', async player => {
      await player.getByRole('button', { name: 'Start', exact: true }).click()
      const canvas = player.getByLabel('Game viewport', { exact: true })
      await player.waitForFunction(litPixels, await canvas.elementHandle())
      await player.screenshot({ path: join(screenshots, 'web-linked-3d-model.png') })
    })
    console.log('Linked models rendered in planar Game Preview and Chromium from the downloaded Player package.')
  } else if (target === 'editor') {
    await authorStarterLevel(page, application)
    const saveAll = page.getByRole('region', { name: 'Content Library', exact: true })
      .getByRole('group', { name: 'Content Library actions', exact: true }).getByRole('button', { name: 'Save All', exact: true })
    const saved = await saveFolder(application, page, projectName, saveAll)
    const expected = verifySavedStarter(saved.data)
    await verifyGameFolders(saved.folder)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'reopened-profile'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await reopenFolder(application, reopened, saved.folder, expected)
    await persistGameSettings(reopened, saved.folder)
    await exerciseNativeLibraryImport(reopened, saved.folder)
    const reopenedWindow = await application.browserWindow(reopened)
    await reopenedWindow.evaluate(window => window.setContentSize(1280, 800))
    await reopened.waitForFunction(() => innerWidth === 1280 && innerHeight === 800)
    await verifyContentLibraryDock(reopened.getByRole('region', { name: 'Game workspace', exact: true }))
    await exerciseCompositionSource(reopened)
    await exerciseProductionLibrary(reopened)
    const sprite = await exerciseLinkedSprites(application, reopened)
    const motionFiles = await exerciseMotionLayer(application, reopened)
    const content = JSON.parse(Buffer.from(motionFiles['game.json']).toString('utf8'))
    assert.equal(content.visuals.filter(visual => visual.id === sprite.compositionId).length, 1)
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    await withWebGame(browser, motionFiles, errors, '/motion-layer/', async player => {
      await player.getByRole('button', { name: 'Start', exact: true }).click()
      const viewport = player.getByLabel('Game viewport')
      await player.waitForFunction(canvas => {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index] === 67 && pixels[index + 1] === 95 && pixels[index + 2] === 213 && pixels[index + 3] === 255) return true
        }
        return false
      }, await viewport.elementHandle())
      await player.waitForFunction(({ canvas, color }) => {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index + 3] === 255 && color.slice(0, 3).every((value, channel) => Math.abs(value - pixels[index + channel]) <= 4)) return true
        }
        return false
      }, { canvas: await viewport.elementHandle(), color: sprite.pixels })
      await player.screenshot({ path: join(screenshots, 'web-motion-layer.png') })
    })
    await browser.close()
    browser = undefined
    await exerciseStartupAndFlow(application, reopened)
    await exerciseSaveConflict(application, reopened, saved.folder)
    console.log('Game Package A: Setup, Settings, startup/flow, preview FPS and tick, lower-dock Content Library migration, visibility and imported thumbnail, native Game folders, keyboard at 200%, dependency Undo/Redo, 2D composition, reopen and save conflict passed.')
  } else if (target === 'editor-actor-parameters') {
    const directory = await mkdtemp(join(screenshots, 'actor-parameters-'))
    const saved = await authorActorParameters(application, page, directory)
    const expected = saved.data.editorSession.gameWorkspace
    await application.close()
    application = await launchPackaged(join(fixture, 'parameters-reopened'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await chooseNativeFolder(application, saved.folder)
    const center = reopened.getByRole('dialog', { name: 'Chorono Projects', exact: true })
    await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
    await center.waitFor({ state: 'hidden' })
    await enter(reopened.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
    const restored = await saveProject(application, reopened, join(fixture, 'parameters-reopened.chorono.json'))
    assert.deepEqual(restored.editorSession.gameWorkspace, expected)
    await dismissSceneSmokeToasts(reopened)
    const viewport = reopened.getByRole('region', { name: 'Game viewport', exact: true })
    await enter(viewport.getByRole('button', { name: 'Game Preview', exact: true }))
    const transport = viewport.getByRole('group', { name: 'Game preview controls', exact: true })
    await enter(transport.getByRole('button', { name: 'Play', exact: true }))
    await transport.getByRole('button', { name: 'Resume', exact: true }).waitFor()
    await viewport.getByLabel('Game preview status').getByText('Tick 1', { exact: true }).waitFor()
    await captureGameWindow(application, reopened, directory, '06-native-reopened-play.png')
    await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
    const files = await exportWebLevel(application, reopened, join(directory, 'actor-parameters.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    assert.deepEqual(content.project.definitions, expected.present.definitions)
    assert.deepEqual(content.project.setupFlows, expected.present.setupFlows)
    assert.equal(content.project.behaviorGraphs[0].code.version, 1)
    await application.close()
    application = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    await withWebGame(browser, files, errors, '/tests/actor-parameters/', async player => {
      await player.getByRole('button', { name: 'Start', exact: true }).click()
      await player.getByRole('status').filter({ hasText: 'Level 1' }).waitFor()
      await player.getByRole('button', { name: 'Resume', exact: true }).waitFor()
      await player.screenshot({ path: join(directory, '07-web.png') })
    })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'actor-parameters-player')
    application = await launchPackaged(join(fixture, 'parameters-player'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    await player.getByRole('button', { name: 'Start', exact: true }).click()
    await player.getByRole('status').filter({ hasText: 'Level 1' }).waitFor()
    await player.getByRole('button', { name: 'Resume', exact: true }).waitFor()
    await player.screenshot({ path: join(directory, '08-macos-player.png') })
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      version: 24, undoRedo: true, nativeReopen: true, nativePlayPausedAtTick: 1, webAndMacPackagePaused: true,
      parameterId: expected.present.definitions[0].parameters.fields[0].id,
    }, null, 2) + '\n')
    console.log(`Actor parameters, Construction, TypeScript Code Component, Undo, native reopen and Player 28 verified: ${directory}`)
  } else if (target === 'editor-tilemap') {
    const directory = await mkdtemp(join(screenshots, 'tilemap-'))
    const authored = await verifyEditorTileMap({ application, page, fixture, directory, enter, chooseCommand,
      editField: editInspectorField, saveProject, capture: captureGameWindow, dismissToasts: dismissSceneSmokeToasts })
    const files = await exportWebLevel(application, page, join(directory, 'tilemap-acceptance.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.deepEqual(content.project.levels[0].tileMaps, [authored.map])
    assert.deepEqual(content.project.tileAtlases.map(atlas => [atlas.id, atlas.revision]), [[authored.map.atlasId, 2]])
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/tiles/scene/', player =>
      verifyTileMapPlayer(player, join(directory, '04-web-tilemap.png')))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'tilemap-player')
    application = await launchPackaged(join(fixture, 'tilemap-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyTileMapPlayer(player, join(directory, '05-macos-tilemap.png'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...authored, web, macOS, runtimeVersion: manifest.runtimeVersion }, null, 2) + '\n')
    console.log(`TileMap, Game collision, Reimport, Undo and Game Player 28 verified: ${directory}`)
  } else if (target === 'editor-prefab') {
    const directory = await mkdtemp(join(screenshots, 'prefab-'))
    const controls = { application, page, fixture, directory, enter, chooseCommand, saveProject, selectComponent, componentNumber,
      addNamedSceneActor, openSceneTool, editField: editInspectorField, capture: captureSceneToolWindow, dismissToasts: dismissSceneSmokeToasts }
    const authored = await verifyEditorPrefab(controls)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'prefab-reopened-profile'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await verifyReopenedPrefab({ ...controls, application, page: reopened }, authored)
    const { prefabId, placements, ids, localWidth, inheritedWidth, inheritedHeight } = authored
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ prefabId, placements, externalTargetId: ids.outside,
      localWidth, inheritedWidth, inheritedHeight, captureUndoRedo: true, updateUndoRedo: true, cloneUndoRedo: true,
      freshProfileReopen: true }, null, 2) + '\n')
    console.log(`Prefab authoring, linked updates, Clone remapping, Undo/Redo and native reopen verified: ${directory}`)
  } else if (target === 'editor-components') {
    const directory = await mkdtemp(join(screenshots, 'component-view-'))
    const saved = await authorComponentDefinition(application, page, directory)
    const expected = verifySavedComponents(saved.data)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'components-reopened-profile'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await reopenComponentDefinition(application, reopened, saved.folder, expected, directory)
    const [definition] = expected.present.definitions
    const [level] = expected.present.levels
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      definitionId: definition.id, definitionRevision: definition.revision, componentId: definition.components[0].id,
      levelId: level.id, actorIds: level.entities.map(entity => entity.id), sourceWidth: 180,
      instanceWidths: [180, 220], restoredAtOpen: true, restoredAfterModeChange: true, restoredAfterResize: true, checkedUnpack: true,
      compactContentSize: [820, 560], compactZoom: 2,
    }, null, 2) + '\n')
    console.log(`Component View setup, standalone definition, shared source application, Revert/Undo/Redo and native reopen verified: ${directory}`)
  } else if (['editor-tools', 'editor-transform', 'editor-multiselect', 'editor-collision'].includes(target)) {
    const { prefix, exercise, reopenFile, verifyReopen, result } = {
      'editor-tools': {
        prefix: 'scene-tools', exercise: exerciseScenePlacementTools, reopenFile: '05-reopened-scene.png',
        result: 'Scene Tool rail, linked Clone, Array, Mirror, Play gating and native reopen verified',
      },
      'editor-transform': {
        prefix: 'scene-transform', exercise: exerciseSceneTransforms, reopenFile: '07-reopened-scene.png',
        result: 'Scene Move, Rotate, Scale, Pivot, 2.5D projection, pointer cancellation, keyboard at 200% and native reopen verified',
      },
      'editor-multiselect': {
        prefix: 'scene-multiselect', exercise: exerciseSceneMultiselect, reopenFile: '05-reopened-scene.png',
        result: 'Shared Actor selection, selection-root transform, atomic collider validation, mixed keyboard edit at 200% and native reopen verified',
      },
      'editor-collision': {
        prefix: 'scene-collision', exercise: exerciseCollisionEditor, reopenFile: '06-reopened-collision.png', verifyReopen: verifyReopenedCollision,
        result: 'Box, Sensor, Fit, atomic Apply, Definition scope, keyboard at 200%, real contact behavior and native reopen verified',
      },
    }[target]
    const directory = await mkdtemp(join(screenshots, prefix + '-'))
    const { saved, expected, evidence } = await exercise(application, page, directory)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, prefix + '-reopened-profile'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await chooseNativeFolder(application, saved.folder)
    const center = reopened.getByRole('dialog', { name: 'Chorono Projects', exact: true })
    await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
    await center.waitFor({ state: 'hidden' })
    await enter(reopened.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
    const roundtrip = await saveProject(application, reopened, join(fixture, prefix + '-reopened.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, expected)
    await dismissSceneSmokeToasts(reopened)
    await verifyReopen?.(application, reopened)
    await captureSceneToolWindow(application, reopened, directory, reopenFile)
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...evidence, freshProfileReopen: true }, null, 2) + '\n')
    console.log(`${result}: ${directory}`)
  } else if (target === 'editor-workshop') {
    const directory = await mkdtemp(join(screenshots, 'object-workshop-'))
    const { saved, evidence } = await authorObjectWorkshop(application, page, directory)
    const expected = saved.data.editorSession.gameWorkspace
    const [game] = expected.present.games
    const [level] = expected.present.levels
    const [definition] = expected.present.definitions
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'workshop-reopened'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    const native = await verifyWorkshopReopen(application, reopened, saved.folder, expected, directory)
    const files = await exportWebLevel(application, reopened, join(directory, 'object-workshop.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(content.entryLevelId, level.id)
    assert.deepEqual(content.project.levels, [level])
    assert.deepEqual(content.project.definitions, [definition])
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/workshop/saved-scene/',
      player => verifyWorkshopPlayer(player, game, level, join(directory, '08-web-workshop.png')))
    await browser.close()
    browser = undefined
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...evidence, ...native, web, gameId: game.id, levelId: level.id,
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity }, null, 2) + '\n')
    console.log(`Object Workshop, linked hierarchy, Construction at 200%, native Play and static Web verified: ${directory}`)
  } else if (target === 'editor-profiles') {
    const directory = await mkdtemp(join(screenshots, 'scene-profiles-'))
    const { saved, evidence } = await authorProfileLevel(application, page, directory)
    const expected = saved.data.editorSession.gameWorkspace
    const [game] = expected.present.games
    const [level, inherited] = expected.present.levels
    assert.equal(level.profile, '2.5d')
    assert.equal(inherited.profile, '2.5d')
    assert.equal(expected.activeLevelId, level.id)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'profiles-reopened'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    const editorEvidence = await verifyProfileReopen(application, reopened, saved.folder, expected, directory)
    const files = await exportWebLevel(application, reopened, join(directory, 'level-profile.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    assert.equal(content.id, game.id)
    assert.equal(content.entryLevelId, level.id)
    assert.deepEqual(content.project.levels, [level])
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const webCenters = await withWebGame(browser, files, errors, '/profiles/saved-scene/',
      player => verifyProfilePlayer(player, game.name, level.name, join(directory, '07-web-25d.png')))
    await browser.close()
    browser = undefined
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...evidence, ...editorEvidence,
      gameId: game.id, inheritedLevelId: inherited.id, profile: level.profile, webCenters, freshProfileReopen: true,
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity }, null, 2) + '\n')
    console.log(`Level Profile, shape palette, keyboard at 200%, Undo/Redo, native reopen and static Web rendering verified: ${directory}`)
  } else if (target === 'editor-camera-follow') {
    const directory = await mkdtemp(join(screenshots, 'camera-follow-'))
    const authored = await authorCameraFollow({ application, page, fixture, directory, enter, tabTo, runGameSetup, chooseCommand,
      editField: editInspectorField, selectComponent, openProfileMenu, sceneMenuItem, showPanel: showGamePanel, compact: setWorkArea,
      capture: captureSceneToolWindow, saveProject, dismissToasts: dismissSceneSmokeToasts })
    await application.close()
    application = await launchPackaged(join(fixture, 'camera-follow-editor-reopened'))
    page = await editorPage(application, errors)
    activePage = page
    const cameraWindow = await application.browserWindow(page)
    await cameraWindow.evaluate(window => window.setContentSize(1440, 900))
    const notes = page.getByRole('button', { name: 'Close release notes' })
    await page.addLocatorHandler(notes, () => notes.press('Enter'))
    await enter(page.getByRole('button', { name: 'Open editor', exact: true }))
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
    await chooser.setFiles(join(fixture, 'camera-follow-landscape.chorono.json'))
    await page.getByText('Loaded scene from camera-follow-landscape.chorono.json', { exact: true }).waitFor()
    const mode = page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true })
    if (await mode.getAttribute('aria-pressed') !== 'true') await enter(mode)
    await usePortraitPreview(page, enter)
    const landscape = await verifyCameraInEditor({ page, playerId: authored.playerId, enter,
      onTerminal: () => captureSceneToolWindow(application, page, directory, '05-landscape-design-portrait-device.png') })
    const roundtrip = await saveProject(application, page, join(fixture, 'camera-follow-after-preview.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, authored.portable.editorSession.gameWorkspace)
    const landscapeFiles = await exportWebLevel(application, page, join(directory, 'camera-landscape.chorono-game.zip'))
    await setPortraitCameraDesign(page, chooseCommand, enter)
    const portrait = await verifyCameraInEditor({ page, playerId: authored.playerId, enter, portrait: true,
      onTerminal: () => captureSceneToolWindow(application, page, directory, '06-portrait-design.png') })
    const portraitFiles = await exportWebLevel(application, page, join(directory, 'camera-portrait.chorono-game.zip'))
    const manifest = JSON.parse(Buffer.from(landscapeFiles['manifest.json']).toString('utf8'))
    const wideContent = JSON.parse(Buffer.from(landscapeFiles['game.json']).toString('utf8'))
    const tallContent = JSON.parse(Buffer.from(portraitFiles['game.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.deepEqual(wideContent.project.levels, tallContent.project.levels)
    assert.equal(wideContent.project.levels[0].camera2d.follow.targetId, authored.playerId)
    assert.deepEqual(tallContent.project.games[0].settings.display, { width: 1080, height: 1920, scaling: 'fit' })
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const webLandscape = await withWebGame(browser, landscapeFiles, errors, '/camera/landscape/', player =>
      verifyStandaloneCamera(player, authored, join(directory, '07-web-landscape.png')))
    const webPortrait = await withWebGame(browser, portraitFiles, errors, '/camera/portrait/', player =>
      verifyStandaloneCamera(player, authored, join(directory, '08-web-portrait.png'), true))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(landscapeFiles, 'camera-follow')
    application = await launchPackaged(join(fixture, 'camera-follow-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macLandscape = await verifyStandaloneCamera(player, authored, join(directory, '09-macos-landscape.png'))
    assert.ok(Math.abs(macLandscape.center - webLandscape.center) < 0.006)
    await application.close()
    application = undefined
    activePage = undefined
    // The first isolated player has been verified. Release its temporary Electron
    // bundle before staging the second architecture-identical player.
    await rm(join(fixture, 'camera-follow-app'), { recursive: true, force: true })
    const portraitBundle = await packageSmokeGame(portraitFiles, 'camera-follow-portrait')
    application = await launchPackaged(join(fixture, 'camera-follow-portrait-player-profile'), portraitBundle)
    const portraitPlayer = await editorPage(application, errors)
    activePage = portraitPlayer
    assert.match(portraitPlayer.url(), /^chorono-game:/)
    const macPortrait = await verifyStandaloneCamera(portraitPlayer, authored, join(directory, '10-macos-portrait.png'), true)
    assert.ok(Math.abs(macPortrait.center - webPortrait.center) < 0.006)
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      runtimeVersion: manifest.runtimeVersion, contentIntegrity: manifest.contentIntegrity, playerId: authored.playerId,
      editor: { landscape, portrait, smoothing: authored.smoothPreview, sourceUnchangedAfterPreview: true, undoRedo: true },
      web: { landscape: webLandscape, portrait: webPortrait }, macOS: { landscape: macLandscape, portrait: macPortrait }, exactWebExportInMacOS: true,
    }, null, 2) + '\n')
    console.log(`Authored Camera2D follow, clamps, portrait design, Chromium and exact ARM64 app pixels verified: ${directory}`)
  } else if (target === 'editor-hud') {
    const directory = await mkdtemp(join(screenshots, 'screen-hud-'))
    const capture = async filename => {
      await dismissSceneSmokeToasts(page)
      await captureSceneToolWindow(application, page, directory, filename)
    }
    const { ids, state } = await authorHud({ application, page, directory, fixture, chooseCommand, enter, tabTo, compact: setWorkArea,
      capture: captureSceneToolWindow, dismissToasts: dismissSceneSmokeToasts, saveProject })
    await usePortraitPreview(page, enter)
    const landscape = await verifyEditorHud({ page, ids, enter, capture: () => capture('03-landscape-on-portrait-device.png') })
    const roundtrip = await saveProject(application, page, join(fixture, 'hud-after-play.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, state)
    const landscapeFiles = await exportWebLevel(application, page, join(directory, 'hud-landscape.chorono-game.zip'))
    await setPortraitCameraDesign(page, chooseCommand, enter)
    const portrait = await verifyEditorHud({ page, ids, enter, portrait: true, capture: () => capture('04-portrait-design.png') })
    const portraitFiles = await exportWebLevel(application, page, join(directory, 'hud-portrait.chorono-game.zip'))
    for (const files of [landscapeFiles, portraitFiles]) {
      const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
      assert.deepEqual(content.visuals.map(visual => visual.id), [ids.composition])
      assert.equal(content.project.games[0].settings.hud.compositionId, ids.composition)
      assert.equal(content.project.levels[0].entities.some(actor => actor.components.some(component => component.type === 'visual2d')), false)
    }
    await application.close()
    application = undefined
    activePage = undefined
    const manifest = JSON.parse(Buffer.from(portraitFiles['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const webLandscape = await withWebGame(browser, landscapeFiles, errors, '/hud/landscape/',
      player => verifyStandaloneHud(player, join(directory, '05-web-landscape.png')))
    const webPortrait = await withWebGame(browser, portraitFiles, errors, '/hud/portrait/',
      player => verifyStandaloneHud(player, join(directory, '06-web-portrait.png'), true), { viewport: { width: 430, height: 790 } })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(portraitFiles, 'hud-portrait')
    application = await launchPackaged(join(fixture, 'hud-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const native = await verifyStandaloneHud(player, join(directory, '07-macos-portrait.png'), true)
    assert.deepEqual(native, webPortrait)
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      runtimeVersion: manifest.runtimeVersion, contentIntegrity: manifest.contentIntegrity,
      hudCompositionId: ids.composition, hudOnlyComposition: true, exactWebExportInMacOS: true,
      editor: { landscape, portrait, keyboardZoom: 2, undoRedo: true, reopened: true, sourceUnchangedAfterPreview: true },
      chromium: { landscape: webLandscape, portrait: webPortrait }, macOS: native,
    }, null, 2) + '\n')
    console.log(`HUD safe area, Art, health and camera independence verified in the editor, Chromium and the ARM64 player: ${directory}`)
  } else if (target === 'editor-ui-screen-hud') {
    const directory = await mkdtemp(join(screenshots, 'bound-ui-screen-'))
    const { ids, screen, workspace } = await authorUiScreenHud({ application, page, fixture, directory, chooseCommand, enter,
      tabTo, compact: setWorkArea, capture: captureSceneToolWindow, verifyFocus: verifyFocusedSceneControl,
      editField: editInspectorField, dismissToasts: dismissSceneSmokeToasts, saveProject })
    await usePortraitPreview(page, enter)
    const editor = await verifyEditorUiScreenHud({ page, ids, enter,
      capture: filename => captureSceneToolWindow(application, page, directory, filename) })
    const roundtrip = await saveProject(application, page, join(fixture, 'bound-hud-after-play.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, workspace)
    const files = await exportWebLevel(application, page, join(directory, 'bound-ui-screen.chorono-game.zip'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.deepEqual(content.project.uiScreens, [screen])
    assert.equal(content.project.games[0].settings.hudScreenId, screen.id)
    assert.deepEqual(content.visuals.map(visual => visual.id), [ids.composition])
    assert.equal(content.visuals[0].scene.parameters[0].defaultValue, .4)
    assert.equal(content.project.levels[0].entities.some(actor => actor.components.some(component => component.type === 'visual2d')), false)
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const chromiumResult = await withWebGame(browser, files, errors, '/ui-screen/hud/',
      player => verifyStandaloneUiScreenHud(player, ids, directory, 'chromium'), { viewport: { width: 430, height: 790 } })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'bound-ui-screen')
    application = await launchPackaged(join(fixture, 'bound-ui-screen-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyStandaloneUiScreenHud(player, ids, directory, 'macos')
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      ids, runtimeVersion: manifest.runtimeVersion, contentIntegrity: manifest.contentIntegrity,
      editor, chromium: chromiumResult, macOS, keyboardZoom: 2, reopened: true,
      undoRedo: true, sourceUnchangedAfterTestAndPlay: true, exactWebExportInMacOS: true,
    }, null, 2) + '\n')
    console.log(`Authored UI Screen data, independent camera and linked 2D animation verified on editor, Chromium and ARM64: ${directory}`)
  } else if (target === 'editor-composition-hud' || target === 'editor-game-data-hud') {
    const gameData = target === 'editor-game-data-hud'
    const directory = await mkdtemp(join(screenshots, gameData ? 'game-data-hud-' : 'composition-hud-'))
    const { ids, state, fieldId } = await authorCompositionHud({ application, page, fixture, directory, chooseCommand, enter,
      tabTo, compact: setWorkArea, capture: captureSceneToolWindow, saveProject, dismissToasts: dismissSceneSmokeToasts }, gameData)
    await usePortraitPreview(page, enter)
    const editor = await verifyCompositionHud(page, 'editor', join(directory, '02-linked-hud-edit.png'), enter)
    const saved = await saveProject(application, page, join(fixture, 'motion-hud-played.chorono.json'))
    assert.deepEqual(saved.editorSession.gameWorkspace, state)
    const files = await exportWebLevel(application, page, join(directory, 'composition-hud.chorono-game.zip'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.equal(content.project.uiScreens, undefined)
    assert.deepEqual(content.project.games[0].settings.hudComposition, state.present.games[0].settings.hudComposition)
    assert.deepEqual(content.visuals.map(visual => visual.id), [ids.composition])
    assert.deepEqual([content.visuals[0].scene.composition.width, content.visuals[0].scene.composition.height], [360, 104])
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const chromiumResult = await withWebGame(browser, files, errors, '/hud/composition/',
      player => verifyCompositionHud(player, 'chromium', join(directory, '03-linked-hud-web.png')), { viewport: { width: 430, height: 790 } })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'composition-hud')
    application = await launchPackaged(join(fixture, 'composition-hud-player-profile'), bundle)
    activePage = await editorPage(application, errors)
    assert.match(activePage.url(), /^chorono-game:/)
    const macOS = await verifyCompositionHud(activePage, 'macos', join(directory, '04-linked-hud-macos.png'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ids, ...(fieldId && { fieldId, authoredDefault: .85, committedValue: 1 }), runtimeVersion: manifest.runtimeVersion,
      contentIntegrity: manifest.contentIntegrity, editor, chromium: chromiumResult, macOS, undoRedo: true,
      openedOriginal2DSource: true, sourceUnchanged: true, authoredGameHudScreen: false, exactWebExportInMacOS: true,
    }, null, 2) + '\n')
    console.log(`2D Motion composition linked as HUD and rendered by the editor, Chromium and ARM64: ${directory}`)
  } else if (target === 'editor-ui-screen-pause') {
    const directory = await mkdtemp(join(screenshots, 'pause-screen-'))
    const { ids, screens, workspace } = await authorPauseScreens({ application, page, fixture, directory, chooseCommand, enter,
      tabTo, compact: setWorkArea, capture: captureSceneToolWindow, verifyFocus: verifyFocusedSceneControl,
      editField: editInspectorField, dismissToasts: dismissSceneSmokeToasts, saveProject })
    await usePortraitPreview(page, enter)
    const editor = await verifyPauseScreenEditor({ page, ids, enter,
      capture: () => captureSceneToolWindow(application, page, directory, '04-editor-paused.png') })
    const roundtrip = await saveProject(application, page, join(fixture, 'pause-after-play.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, workspace)
    const { workspace: graphWorkspace, ...graphEditor } = await authorVisualCodePause({ application, page, fixture, directory,
      enter, capture: captureSceneToolWindow, showPanel: showGamePanel, saveProject })
    const files = await exportWebLevel(application, page, join(directory, 'pause-screen.chorono-game.zip'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.equal(manifest.behavior.registryVersion, 11)
    assert.deepEqual(content.project.behaviorGraphs, graphWorkspace.present.behaviorGraphs)
    const program = content.behaviorPrograms.find(program => program.id === graphEditor.graphId)
    const pause = program.instructions[program.nodeIds.indexOf(graphEditor.nodeId)]
    assert.deepEqual(pause, { type: 'pauseGame', opcode: 12 })
    assert.deepEqual(Object.fromEntries(content.project.uiScreens.map(screen => [screen.role, screen])),
      Object.fromEntries(screens.map(screen => [screen.role, screen])))
    const settings = content.project.games.find(game => game.id === ids.game).settings
    assert.equal(settings.hudScreenId, ids.hud)
    assert.equal(settings.pauseScreenId, ids.pause)
    assert.deepEqual(content.visuals.map(visual => visual.id), [ids.composition])
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const chromiumResult = await withWebGame(browser, files, errors, '/ui-screen/pause/', async player => ({
      graph: await verifyVisualCodePausePlayer(player, join(directory, 'chromium-visual-code-paused.png')),
      controls: await verifyPauseScreenPlayer(player, directory, 'chromium', false),
    }), { viewport: { width: 430, height: 790 }, hasTouch: true })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'pause-screen')
    application = await launchPackaged(join(fixture, 'pause-player-profile'), bundle)
    activePage = await editorPage(application, errors)
    assert.match(activePage.url(), /^chorono-game:/)
    const macOS = {
      graph: await verifyVisualCodePausePlayer(activePage, join(directory, 'macos-visual-code-paused.png')),
      controls: await verifyPauseScreenPlayer(activePage, directory, 'macos', false),
    }
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      ids, runtimeVersion: manifest.runtimeVersion, contentIntegrity: manifest.contentIntegrity,
      editor, graphEditor, chromium: chromiumResult, macOS, keyboardZoom: 2, reopened: true,
      undoRedo: true, sourceUnchangedAfterPlay: true, exactWebExportInMacOS: true,
    }, null, 2) + '\n')
    console.log(`Authored Pause/Resume, frozen simulation and focus verified in the editor, Chromium and ARM64: ${directory}`)
  } else if (target === 'editor-emitter') {
    const directory = await mkdtemp(join(screenshots, 'particle-emitter-'))
    const { ids, actorIds, state, expected, observed } = await authorParticleEmitters({ application, page, fixture, directory,
      enter, chooseCommand, tabTo, compact: setWorkArea, showPanel: showGamePanel, capture: captureSceneToolWindow, saveProject,
      dismissToasts: dismissSceneSmokeToasts, openProfileMenu, sceneMenuItem, chooseProfileMenuItem, editField: editInspectorField })
    const files = await exportWebLevel(application, page, join(directory, 'particles.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.deepEqual(content.visuals.map(visual => visual.id), [ids.composition])
    assert.deepEqual(content.project.levels[0].entities, state.present.levels[0].entities)
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/particles/authored/', player => verifyParticlePlayer(player, directory, 'web'))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'particle-emitter')
    application = await launchPackaged(join(fixture, 'particle-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyParticlePlayer(player, directory, 'macos')
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      runtimeVersion: manifest.runtimeVersion, contentIntegrity: manifest.contentIntegrity, ids, actorIds,
      keyboardZoom: 2, undoAndReopen: true, sourceUnchangedAfterPlay: true, exactWebExportInMacOS: true,
      editor: { expected, observed }, chromium: web, macOS,
    }, null, 2) + '\n')
    console.log(`Analytical Particle Emitter Scene/Preview, chromium and exact ARM64 package verified: ${directory}`)
  } else if (target === 'editor-flow-slots') {
    const directory = await mkdtemp(join(screenshots, 'flow-slots-'))
    const observed = await verifyEditorFlowSlots({ application, page, directory, fixture, enter, chooseCommand,
      editField: editInspectorField, saveProject, capture: captureGameWindow, dismissToasts: dismissSceneSmokeToasts })
    await writeFile(join(directory, 'evidence.json'), JSON.stringify(observed, null, 2) + '\n')
    console.log(`Authored Game Flow, Result, three checkpoint slots and explicit native recovery verified: ${directory}`)
  } else if (target === 'editor-main-menu') {
    const directory = await mkdtemp(join(screenshots, 'main-menu-'))
    const { workspace, ids, projectName: name } = await authorAndVerifyMainMenu({
      application, page, directory, fixture, enter, chooseCommand, runGameSetup,
      editField: editInspectorField, saveProject, usePortraitPreview,
      capture: captureGameWindow, dismissToasts: dismissSceneSmokeToasts,
    })
    const saved = await saveFolder(application, page, name)
    assert.deepEqual(saved.data.editorSession.gameWorkspace, workspace)
    await application.close()
    application = await launchPackaged(join(fixture, 'main-menu-reopened-profile'))
    activePage = await editorPage(application, errors)
    await verifyReopenedMainMenu({ application, page: activePage, folder: saved.folder, fixture,
      workspace, enter, chooseNativeFolder, saveProject })
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      ids, displayProfiles: ['16:9', '9:16'], continueDisabledWithoutCheckpoint: true,
      startLevel: 'Level 1', changedEntry: 'Editor Stage', continuedLevel: 'Level 1',
      actionUndoRedo: true, nativeFolderReopen: true, previewCheckpointIsolatedFromFreshProfile: true,
    }, null, 2) + '\n')
    console.log(`Authored Main Menu, 2D import, Start, valid Continue and native folder reopen verified: ${directory}`)
  } else if (target === 'editor-ui-screen') {
    const directory = await mkdtemp(join(screenshots, 'ui-screen-authoring-'))
    const authored = await authorUiScreen({ application, page, fixture, directory, enter, tabTo, compact: setWorkArea,
      capture: captureSceneToolWindow, verifyFocus: verifyFocusedSceneControl, runGameSetup, editField: editInspectorField, saveProject })
    const savedFolder = await saveFolder(application, page, 'UI Screen Authoring Smoke')
    assert.deepEqual(savedFolder.data.editorSession.gameWorkspace, authored.workspace)
    await application.close()
    application = await launchPackaged(join(fixture, 'ui-screen-reopened-profile'))
    activePage = await editorPage(application, errors)
    await verifyReopenedUiScreen({ application, page: activePage, directory, fixture, authored, enter, chooseCommand,
      capture: captureSceneToolWindow, saveProject, dismissToasts: dismissSceneSmokeToasts })
    console.log('Game UI Screen portable reopen passed in a fresh profile.')
    await application.close()
    application = await launchPackaged(join(fixture, 'ui-screen-reopened-folder-profile'))
    activePage = await editorPage(application, errors)
    await verifyReopenedUiScreen({ application, page: activePage, directory, fixture, authored, enter, chooseCommand,
      capture: captureSceneToolWindow, saveProject, dismissToasts: dismissSceneSmokeToasts,
      folder: savedFolder.folder, chooseNativeFolder })
    console.log('Game UI Screen native folder reopen passed in a fresh profile.')
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ screen: authored.screen, ids: authored.ids, creationForm: authored.creationForm,
      layout: { landscape: authored.landscape, portraitDevice: authored.portrait, squareDevice: authored.square,
        authoredPortrait: authored.authoredPortrait, compact: authored.compactLayout }, keyboardZoom: 2, compactPanelsNeverOverlap: true,
      oneWidthUndoAndRedo: true, oneProfileUndo: true, previewControlsPreserveHistory: true,
      nativeFolderSaved: true, freshProfilePortableReopen: true, freshProfileNativeReopen: true }, null, 2) + '\n')
    console.log(`Game UI Screen creation, anchoring, device preview, keyboard at 200%, Undo/Redo and both reopen paths verified: ${directory}`)
  } else if (target === 'editor-light2d') {
    const directory = await mkdtemp(join(screenshots, 'light-2d-'))
    const { ids, lightId, state, expected, observed } = await authorLight2D({ application, page, fixture, directory, enter, chooseCommand,
      tabTo, compact: setWorkArea, capture: captureSceneToolWindow, saveProject,
      dismissToasts: dismissSceneSmokeToasts, openProfileMenu, sceneMenuItem, chooseProfileMenuItem, editField: editInspectorField })
    const files = await exportWebLevel(application, page, join(directory, 'point-light.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.deepEqual(content.visuals, [])
    assert.deepEqual(content.project.levels[0].entities, state.present.levels[0].entities)
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/lights/authored/', player => verifyLight2DPlayer(player, directory, 'web'))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'light-2d')
    application = await launchPackaged(join(fixture, 'light-2d-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyLight2DPlayer(player, directory, 'macos')
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      runtimeVersion: manifest.runtimeVersion, contentIntegrity: manifest.contentIntegrity, ids, lightId,
      keyboardZoom: 2, undoAndReopen: true, independentGizmos: true, exactWebExportInMacOS: true,
      editor: { expected, observed }, chromium: web, macOS,
    }, null, 2) + '\n')
    console.log(`Point Light 2D, independent Scene layers, chromium and exact ARM64 package verified: ${directory}`)
  } else if (target === 'editor-input-map') {
    const directory = await mkdtemp(join(screenshots, 'input-map-'))
    const enterEditor = async current => {
      const releaseNotes = current.getByRole('button', { name: 'Close release notes' })
      await current.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
      await enter(current.getByRole('button', { name: 'Open editor', exact: true }))
    }
    await enterEditor(page)
    const save = name => saveProject(application, page, join(fixture, `${name}.chorono.json`))
    await seedSharedInputGame(page, { root: fixture, save }, chooseCommand, enter)
    const authored = await authorInputMap({ application, page, directory, chooseCommand, enter, compact: setWorkArea,
      tabTo, capture: captureSceneToolWindow, save })
    await application.close()
    application = await launchPackaged(join(fixture, 'input-reopened-profile'))
    page = await editorPage(application, errors)
    activePage = page
    await enterEditor(page)
    await openInputProject(page, join(fixture, 'input-redone.chorono.json'), chooseCommand, enter)
    assert.deepEqual((await save('input-reopened')).editorSession.gameWorkspace, authored.applied)
    const playStopCycles = await verifyMappedEditor({ application, page, directory, enter, capture: captureSceneToolWindow })
    const previewInput = await verifyPreviewInput({ application, page, directory, enter, capture: captureSceneToolWindow })
    assert.deepEqual((await save('input-after-play')).editorSession.gameWorkspace, authored.applied)
    const files = await exportWebLevel(application, page, join(directory, 'input-map.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.equal(content.project.games.length, 1)
    assert.equal(content.id, authored.gameId)
    assert.deepEqual(content.project.games[0].settings.input, authored.mappings)
    await chooseCommand(page, 'Game', 'New Game…')
    await runGameSetup(page, 'Keyboard preset verification', { inputPreset: 'keyboard',
      captureDefaults: () => captureSceneToolWindow(application, page, directory, '00-setup-input-preset.png') })
    const withPreset = (await save('input-preset')).editorSession.gameWorkspace
    const createdPreset = withPreset.present.games.find(item => item.name === 'Keyboard preset verification')
    assert.ok(createdPreset)
    assert.deepEqual(createdPreset.settings.input.devices, { keyboard: true, gamepad: false, touch: false })
    assert.equal(withPreset.activeGameId, createdPreset.id)
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/input/authored/', player =>
      verifyMappedPlayer(player, directory, 'web'), { hasTouch: true })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'input-map')
    application = await launchPackaged(join(fixture, 'input-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyMappedPlayer(player, directory, 'macos')
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ gameId: authored.gameId, mappings: authored.mappings,
      undoSteps: 1, playStopCycles, zoom: 2, draftTrace: authored.draftTrace, previewInput,
      setupPreset: createdPreset.settings.input.devices, web, macOS,
      runtimeVersion: manifest.runtimeVersion, exactWebExportInMacOS: true,
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity }, null, 2) + '\n')
    console.log(`Configured keyboard, gamepad and touch input in the signed editor and exact web/macOS package: ${directory}`)
  } else if (target === 'editor-side-scroller') {
    const directory = await mkdtemp(join(screenshots, 'side-scroller-'))
    const authored = await authorSideScroller({ application, page, fixture, directory, enter, chooseCommand, addComponent,
      selectComponent, editField: editInspectorField, capture: captureSceneToolWindow, compact: setWorkArea,
      showPanel: showGamePanel, saveProject, runGameSetup })
    const files = await exportWebLevel(application, page, join(directory, 'side-scroller.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    const level = content.project.levels.find(item => item.id === authored.levelId)
    assert.deepEqual(level.physics2d, authored.physics)
    const controller = level.entities.find(item => item.name === 'Player').components.find(item => item.type === 'animationController2d')
    assert.deepEqual(controller, authored.binding)
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/side-scroller/grounding/', player =>
      verifySideScrollerPlayer(player, authored.levelName, directory, 'web'), { hasTouch: true })
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'side-scroller')
    application = await launchPackaged(join(fixture, 'side-scroller-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifySideScrollerPlayer(player, authored.levelName, directory, 'macos')
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...authored, web, macOS, runtimeVersion: manifest.runtimeVersion,
      exactWebExportInMacOS: true, contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity }, null, 2) + '\n')
    console.log(`Side Scroller physics, Grounded/Jump trace, and shared web/macOS input verified: ${directory}`)
  } else if (target === 'editor-speed-blend') {
    const directory = await mkdtemp(join(screenshots, 'speed-blend-'))
    const ids = await authorSpeedBlend({ application, page, fixture, directory, enter, chooseCommand,
      editField: editInspectorField, capture: captureGameWindow })
    const files = await exportWebLevel(application, page, join(directory, 'speed-blend.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    const state = content.visuals[0].scene.stateMachines.find(machine => machine.id === ids.machine).states[0]
    assert.deepEqual(state.speedBlend, { version: 1, samples: [
      { speed: 0, timelineId: ids.idleClip }, { speed: 80, timelineId: 'walk-clip' }, { speed: 200, timelineId: ids.runClip },
    ] })
    await application.close()
    application = undefined
    activePage = undefined
    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/animation/speed-blend/', player =>
      verifySpeedBlendPlayer(player, join(directory, 'web-speed-blend.png')))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'speed-blend')
    application = await launchPackaged(join(fixture, 'speed-blend-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifySpeedBlendPlayer(player, join(directory, 'macos-speed-blend.png'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ web, macOS, speedBlend: state.speedBlend,
      runtimeVersion: manifest.runtimeVersion }, null, 2) + '\n')
    console.log(`Speed Blend authoring, exact phase readout and standalone player pixels verified: ${directory}`)
  } else if (target === 'editor-animation-events') {
    const directory = await mkdtemp(join(screenshots, 'animation-events-'))
    const evidence = await verifyAnimationEvents({ application, page, fixture, directory, enter, chooseCommand,
      editField: editInspectorField, saveProject, capture: captureGameWindow, dismissToasts: dismissSceneSmokeToasts })
    const files = await exportWebLevel(application, page, join(directory, 'animation-events.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    const { compositionId, timelineId, eventId, nodeId } = evidence.route
    const source = content.visuals.find(visual => visual.id === compositionId).scene.timelines.find(timeline => timeline.id === timelineId)
    assert.deepEqual(source.events.find(event => event.id === eventId), evidence.event)
    const program = content.behaviorPrograms.find(program => program.nodeIds.includes(nodeId))
    assert.deepEqual(program.animationEvents, [{ compositionId, timelineId, eventId, target: program.nodeIds.indexOf(nodeId) }])
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/animation/events/', player =>
      verifyAnimationEventPlayer(player, join(directory, '04-web-timeline-event.png')))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'animation-events')
    application = await launchPackaged(join(fixture, 'animation-events-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyAnimationEventPlayer(player, join(directory, '05-macos-timeline-event.png'))
    assert.deepEqual(web, macOS)
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...evidence, web, macOS,
      runtimeVersion: manifest.runtimeVersion, exactWebExportInMacOS: true,
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity }, null, 2) + '\n')
    console.log(`2D Timeline event authoring, native reopen, fixed-tick action trace and matching Chromium/macOS playback verified: ${directory}`)
  } else if (target === 'editor-animation-controller') {
    const directory = await mkdtemp(join(screenshots, 'animation-controller-'))
    const authored = await authorAnimationController({ application, page, fixture, directory, enter, chooseCommand,
      editField: editInspectorField, capture: captureGameWindow, compact: setWorkArea, tabTo, saveProject })
    const files = await exportWebLevel(application, page, join(directory, 'animation-controller.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    assert.equal(manifest.runtimeVersion, 28)
    assert.equal(content.entryLevelId, authored.ids.level)
    assert.equal(content.visuals.length, 1)
    assert.equal(content.visuals[0].id, authored.ids.composition)
    assert.deepEqual(content.visuals[0].scene.stateMachines.map(machine => machine.id), ['other', authored.ids.machine])
    const entities = content.project.levels.find(level => level.id === authored.ids.level).entities
    for (const id of [authored.ids.player, authored.ids.spectator]) {
      const controller = entities.find(entity => entity.id === id).components.find(component => component.type === 'animationController2d')
      assert.equal(controller.stateMachineId, authored.ids.machine)
      assert.equal(controller.speedParameterId, authored.ids.speed)
    }
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/animation/locomotion/', player =>
      verifyAnimationControllerPlayer(player, join(directory, '05-web-locomotion.png')))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'animation-controller')
    application = await launchPackaged(join(fixture, 'animation-controller-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyAnimationControllerPlayer(player, join(directory, '06-macos-locomotion.png'))
    assert.ok(web.running.localX.every((offset, index) => Math.abs(offset - macOS.running.localX[index]) <= .6))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...authored, web, macOS,
      runtimeVersion: manifest.runtimeVersion, exactWebExportInMacOS: true,
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity }, null, 2) + '\n')
    console.log(`Animation Controller binding, fixed Step blend, linked 2D source, and shared Web/macOS poses verified: ${directory}`)
  } else if (target === 'editor-typed-grip') {
    const directory = await mkdtemp(join(screenshots, 'typed-grip-'))
    const authored = await authorTypedGrip({ application, page, fixture, directory, enter, chooseCommand,
      editField: editInspectorField, capture: captureGameWindow, compact: setWorkArea, tabTo })
    const files = await exportWebLevel(application, page, join(directory, 'typed-grip.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    const [program] = content.behaviorPrograms
    assert.equal(program.version, 2)
    assert.equal(program.reachableData.length, 5)
    assert.equal(manifest.runtimeVersion, 28)
    assert.equal(manifest.behavior.wasmIntegrity, `sha256-${createHash('sha256').update(files['behavior.wasm']).digest('base64')}`)
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const web = await withWebGame(browser, files, errors, '/grip/authored/', player =>
      verifyTypedGripPlayer(player, join(directory, '05-web-open-hinge.png')))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'typed-grip')
    application = await launchPackaged(join(fixture, 'typed-grip-player-profile'), bundle)
    const player = await editorPage(application, errors)
    activePage = player
    assert.match(player.url(), /^chorono-game:/)
    const macOS = await verifyTypedGripPlayer(player, join(directory, '06-macos-open-hinge.png'))
    assert.deepEqual(web, macOS)
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ ...authored, web, macOS,
      runtimeVersion: manifest.runtimeVersion, programVersion: program.version, exactWebExportInMacOS: true,
      contentIntegrity: manifest.contentIntegrity, wasmIntegrity: manifest.behavior.wasmIntegrity }, null, 2) + '\n')
    console.log(`Typed Hand/Grip graph, exact live angle and byte-identical Web/macOS package verified: ${directory}`)
  } else if (target === 'editor-visual-code') {
    const directory = await mkdtemp(join(screenshots, 'visual-code-'))
    const { saved, expected, graphId, hint, dial, actorId, library, focusedPin } = await authorVisualCode(application, page, directory)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'visual-code-reopened'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await chooseNativeFolder(application, saved.folder)
    const center = reopened.getByRole('dialog', { name: 'Chorono Projects', exact: true })
    await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
    await center.waitFor({ state: 'hidden' })
    await enter(reopened.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
    const roundtrip = await saveProject(application, reopened, join(fixture, 'code-reopened.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, expected)
    await dismissSceneSmokeToasts(reopened)
    await verifyVisualCodePlay(application, reopened, directory)
    const afterPlay = await saveProject(application, reopened, join(fixture, 'code-after-play.chorono.json'))
    assert.deepEqual(afterPlay.editorSession.gameWorkspace, expected)

    const files = await exportWebLevel(application, reopened, join(directory, 'visual-code.chorono-game.zip'))
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    const [program] = content.behaviorPrograms
    assert.equal(program.id, graphId)
    assert.deepEqual(content.project.behaviorGraphs, expected.present.behaviorGraphs)
    const hintPc = program.nodeIds.indexOf(hint.id), dialPc = program.nodeIds.indexOf(dial.id)
    assert.notEqual(hintPc, -1)
    assert.notEqual(dialPc, -1)
    assert.equal(program.entries.interact, hintPc)
    assert.equal(program.instructions[hintPc].next, dialPc)
    assert.equal(program.instructions[hintPc].text, visualCodeHint)
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    const wasmIntegrity = `sha256-${createHash('sha256').update(files['behavior.wasm']).digest('base64')}`
    assert.equal(manifest.runtimeVersion, 28)
    assert.deepEqual(manifest.behavior, { programVersion: 2, registryVersion: 11, abiVersion: 2, wasmIntegrity })
    const actor = expected.present.levels[0].entities.find(item => item.id === actorId)
    assert.ok(actor)
    const debuggerEvidence = await verifyVisualCodeDebugger({ application, page: reopened, directory, actor, hint, dial,
      expectedHint: visualCodeHint, enter, capture: captureSceneToolWindow, compact: setWorkArea, editField: editInspectorField })
    const afterDebug = (await saveProject(application, reopened, join(fixture, 'code-after-debug.chorono.json'))).editorSession.gameWorkspace
    assert.deepEqual(afterDebug.present.levels, expected.present.levels)
    const savedGraph = afterDebug.present.behaviorGraphs.find(item => item.id === graphId)
    assert.deepEqual(savedGraph.nodes.map(node => node.id), [hint.id, dial.id])
    assert.equal(savedGraph.nodes[0].text, debuggerEvidence.newHint)
    assert.equal(afterDebug.past.length, expected.past.length + 4, 'Only the authored graph edits enter source history.')
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    const [level] = expected.present.levels
    await withWebGame(browser, files, errors, '/visual-code/authored/', player =>
      verifyVisualCodePlayer(player, level.name, join(directory, '04-web-authored-graph.png')))
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'visual-code')
    application = await launchPackaged(join(fixture, 'visual-code-player-profile'), bundle)
    const player = await editorPage(application, errors)
    assert.match(player.url(), /^chorono-game:/)
    activePage = player
    await verifyVisualCodePlayer(player, level.name, join(directory, '06-macos-authored-graph.png'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({
      graphId, actorId, hintNodeId: hint.id, dialNodeId: dial.id, hintPc, dialPc, programVersion: program.version, wasmIntegrity,
      expectedHint: visualCodeHint, keyboardZoom: 2, focusedPin, keyboardExecutionWire: true, pointerExecutionWire: true,
      undoRestoredOnlyLastWire: true, reopenedPortableSource: true, playPreservedHistory: true, library,
      debugger: debuggerEvidence,
      targets: ['editor', 'static-chromium', 'macos-arm64'], byteIdenticalWebAndMacResources: true,
    }, null, 2) + '\n')
    console.log(`Visual Code, keyboard at 200%, real pointer wire, typed IR, Undo/Redo, native reopen and same editor/Web/macOS effect verified: ${directory}`)
  } else if (target === 'editor-g1') {
    const directory = await mkdtemp(join(screenshots, 'g1-same-source-'))
    const saved = await authorG1Level(application, page, directory)
    const expected = saved.data.editorSession.gameWorkspace
    const [level] = expected.present.levels
    const [game] = expected.present.games
    const [entity, marker, actor] = level.entities
    const [{ compositionId }] = entity.components
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'g1-reopened-profile'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await chooseNativeFolder(application, saved.folder)
    const center = reopened.getByRole('dialog', { name: 'Chorono Projects', exact: true })
    await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
    await center.waitFor({ state: 'hidden' })
    await enter(reopened.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Game', exact: true }))
    const roundtrip = await saveProject(application, reopened, join(fixture, 'g1-reopened.chorono.json'))
    assert.deepEqual(roundtrip.editorSession.gameWorkspace, expected)
    const transport = reopened.getByRole('group', { name: 'Game preview controls' })
    await enter(transport.getByRole('button', { name: 'Play Game', exact: true }))
    const status = reopened.getByLabel('Game preview status')
    await status.getByText('Running instance', { exact: true }).waitFor()
    await verifyG1Visual(reopened, reopened.getByRole('group', { name: 'Game input viewport' }).locator('canvas'))
    const playerActor = reopened.locator('[data-game-viewport-view="preview"] [data-player="true"]')
    const playerNode = await playerActor.elementHandle()
    await reopened.waitForFunction(node => Number.parseFloat(node.style.left) === 590, playerNode)
    await reopened.keyboard.down('ArrowRight')
    try { await reopened.waitForFunction(node => Math.abs(Number.parseFloat(node.style.left) - 640) < 0.001, playerNode) }
    finally { await reopened.keyboard.up('ArrowRight') }
    await reopened.screenshot({ path: join(directory, 'editor-play.png') })
    await enter(transport.getByRole('button', { name: 'Stop', exact: true }))
    await status.getByText('Editing', { exact: true }).waitFor()
    const afterPlay = await saveProject(application, reopened, join(fixture, 'g1-after-play.chorono.json'))
    assert.deepEqual(afterPlay.editorSession.gameWorkspace, expected)

    const zip = join(directory, 'g1-same-source.chorono-game.zip')
    const files = await exportWebLevel(application, reopened, zip)
    const content = JSON.parse(Buffer.from(files['game.json']).toString('utf8'))
    assert.equal(content.id, game.id)
    assert.equal(content.entryLevelId, level.id)
    assert.deepEqual(content.project.levels, [level])
    assert.deepEqual(content.visuals.map(visual => visual.id), [compositionId])
    assert.ok(content.visuals[0].scene.layers.some(layer => layer.id === 'rect_1'))
    await application.close()
    application = undefined
    activePage = undefined

    browser = await chromium.launch({ headless: true, ...(process.env.CHORONO_SMOKE_CHROME ? { executablePath: process.env.CHORONO_SMOKE_CHROME } : {}) })
    await verifyG1WebPackage(browser, files, errors, game.name, level.name, directory)
    await browser.close()
    browser = undefined
    const bundle = await packageSmokeGame(files, 'g1')
    application = await launchPackaged(join(fixture, 'g1-player-profile'), bundle)
    const player = await editorPage(application, errors)
    assert.match(player.url(), /^chorono-game:/)
    activePage = player
    await verifyG1Player(player, game.name, level.name)
    await player.screenshot({ path: join(directory, 'macos-player.png') })
    const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
    await writeFile(join(directory, 'evidence.json'), JSON.stringify({ gameId: game.id, levelId: level.id,
      entityId: entity.id, compositionId, camera2d: level.camera2d, offFrameEntityId: marker.id,
      motion: { playerId: actor.id, action: 'ArrowRight', startX: 590, expectedWallContactX: 640 },
      contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity,
      targets: ['editor-empty-play', 'editor-scene', 'editor-preview', 'editor-play', 'web', 'macos-arm64'] }, null, 2) + '\n')
    console.log(`G1 same-source Scene, Preview, keyboard and packaged runtime evidence: ${directory}`)
  } else if (target === 'editor-web') {
    await authorStarterLevel(page)
    console.log('Game Package A: browser-host Setup, Settings, viewport, Content Library, authoring and dependency Undo/Redo passed.')
  } else {
    await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
    assert.match(page.url(), /^chorono-game:/)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Courtyard' }).waitFor()
    if (process.env.CHORONO_EXPECT_CONFIGURED_GAME === '1') {
      const canvas = page.getByLabel('Game viewport')
      assert.equal(await canvas.getAttribute('data-game-display'), 'integer')
      await page.waitForFunction(element => {
        const context = element.getContext('2d')
        const y = Math.floor(element.height / 4)
        const outside = context.getImageData(0, y, 1, 1).data
        const inside = context.getImageData(Math.floor(element.width / 2), y, 1, 1).data
        return outside[0] === 16 && outside[3] === 255 && inside[0] === 23 && inside[3] === 255
      }, await canvas.elementHandle())
    }
    await page.waitForTimeout(75)
    await page.keyboard.press('e')
    await page.keyboard.down('d')
    await page.waitForTimeout(600)
    await page.keyboard.up('d')
    await page.keyboard.press('e')
    await page.getByRole('status').filter({ hasText: 'Bridge' }).waitFor()
    await page.getByRole('button', { name: 'Save checkpoint' }).click()
    await page.getByRole('status').filter({ hasText: 'Checkpoint saved.' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('status').filter({ hasText: 'Bridge' }).waitFor()
    await page.screenshot({ path: join(screenshots, 'mac-bridge.png') })
  }
  assert.deepEqual(errors, [])
  console.log(`Packaged ${target} Game smoke passed.`)
} catch (error) {
  if (activePage) {
    const failure = join(screenshots, `game-${target}-failed.png`)
    await activePage.screenshot({ path: failure, timeout: 3000 }).catch(() => {})
    const state = await activePage.locator('body').innerText({ timeout: 3000 }).catch(() => '')
    console.error('Smoke received:', state.slice(0, 1400), errors, failure)
  }
  throw error
} finally {
  await application?.close()
  await browser?.close()
  await rm(fixture, { recursive: true, force: true })
}
