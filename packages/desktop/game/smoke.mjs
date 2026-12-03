import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, _electron as electron } from 'playwright'
import { chooseCommand, saveProject, smokePort } from '../smoke.mjs'
import { ProjectStore } from '../project/store.cjs'

const [target, app, extra] = process.argv.slice(2)
if (!['editor', 'editor-web', 'player'].includes(target) || !app || extra) {
  throw new Error('Usage: node packages/desktop/game/smoke.mjs editor|player <application.app>, or editor-web <local URL>')
}
const fixture = await realpath(await mkdtemp(join(tmpdir(), 'chorono-game-electron-')))
const screenshots = fileURLToPath(new URL('../../../build/desktop/game-qa/', import.meta.url))
const projectName = 'Game Package A Smoke'
const gameName = 'Valley Gate Smoke'
const libraryDefinition = 'Gate Source'
await mkdir(screenshots, { recursive: true })

/** Launch one packaged target with isolated recovery and a fresh native loopback host. */
async function launchPackaged(profile) {
  const directory = join(resolve(app), 'Contents', 'MacOS')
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
async function tabTo(page, destination) {
  for (let step = 0; step < 100; step++) {
    if (await destination.evaluate(node => node.ownerDocument.activeElement === node)) return
    await page.keyboard.press('Tab')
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

/** Create the first Game under this project, retaining the wizard's authored defaults. */
async function runGameSetup(page) {
  const setup = page.getByRole('dialog', { name: 'Game Setup', exact: true })
  await setup.waitFor()
  assert.equal(await setup.getByRole('radio', { name: /Blank 2D/ }).isChecked(), true)
  assert.equal(await setup.getByRole('radio', { name: /Blank 3D/ }).isDisabled(), true)
  const next = setup.getByRole('button', { name: 'Next', exact: true })
  await tabTo(page, next)
  await page.keyboard.press('Enter')
  const name = setup.getByRole('textbox', { name: 'Game name', exact: true })
  await tabTo(page, name)
  await name.fill(gameName)
  await setup.getByRole('combobox', { name: 'Resolution preset', exact: true }).selectOption('portrait')
  await enter(next)
  await setup.getByText('1080 × 1920 px', { exact: true }).waitFor()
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

  const previewButton = workspace.getByRole('button', { name: 'Game Preview', exact: true })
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

/** Navigate the actual library, change its view, then author one definition in the selected folder. */
async function exerciseContentLibrary(page, library) {
  const sources = library.getByRole('navigation', { name: 'Content Library sources', exact: true })
  const location = library.getByRole('navigation', { name: 'Content Library location', exact: true })
  const cards = library.getByRole('list', { name: 'Folder contents', exact: true })
  const actions = library.getByRole('group', { name: 'Content Library actions', exact: true })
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
  await enter(sources.getByRole('button', { name: 'GameObjects', exact: true }))
  await enter(actions.getByRole('button', { name: 'Add', exact: true }))
  await enter(page.getByRole('menuitem', { name: 'Object definition', exact: true }))
  const create = page.getByRole('dialog', { name: 'New object definition', exact: true })
  const name = create.getByRole('textbox', { name: 'Object definition name', exact: true })
  await name.fill(libraryDefinition)
  await name.press('Enter')
  const card = cards.getByRole('button', { name: new RegExp(`^${libraryDefinition} Object definition`) })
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
  const componentSelect = inspector.getByRole('combobox', { name: 'Component to add', exact: true })
  const addComponent = inspector.getByRole('button', { name: 'Add component', exact: true })
  const collider = inspector.getByRole('textbox', { name: 'Collider width', exact: true })
  const speed = inspector.getByRole('textbox', { name: 'Player speed', exact: true })
  await sceneObject('Level 1').waitFor()
  await exerciseContentLibrary(page, await verifyContentLibraryDock(workspace))
  await enter(sceneObject('Add empty object'))
  const newObject = page.getByRole('dialog', { name: 'New object', exact: true })
  await newObject.getByRole('textbox', { name: 'Object name', exact: true }).press('Enter')
  await showGamePanel(page, 'Game Inspector', inspector)
  await inspector.getByText('Scene instance', { exact: true }).waitFor()
  const objectName = inspector.getByRole('textbox', { name: 'Object name', exact: true })
  await objectName.fill('Player')
  await objectName.press('Enter')
  assert.equal(await collider.count(), 0)
  assert.equal(await speed.count(), 0)
  await componentSelect.selectOption({ label: 'Player motion' })
  await enter(addComponent)
  await collider.waitFor()
  await speed.waitFor()
  const player = sceneObject('Player')
  const historyFocus = page.getByRole('tab', { name: 'Game Inspector', exact: true })
  await historyFocus.press('Meta+z')
  await collider.waitFor({ state: 'hidden' })
  await speed.waitFor({ state: 'hidden' })
  await showGamePanel(page, 'Game Explorer', explorer)
  assert.equal(await player.getAttribute('aria-pressed'), 'true', 'Undo must keep the created object and its selection.')
  await showGamePanel(page, 'Game Inspector', inspector)
  await historyFocus.press('Meta+Shift+z')
  await collider.waitFor()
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
    const window = await native.browserWindow(page)
    const png = await window.evaluate(async browserWindow => (await browserWindow.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(screenshots, 'editor-A-200-percent.png'), Buffer.from(png, 'base64'))
  } else {
    await page.screenshot({ path: join(screenshots, 'editor-A-web.png') })
  }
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
  assert.equal(gameSource.settings.editorStartupLevelId, level.id)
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
  await enter(project.getByRole('button', { name: 'Close Project', exact: true }))
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await showGamePanel(page, 'Game Inspector', inspector)
  await enter(inspector.getByRole('button', { name: 'Open composition', exact: true }))
  assert.equal(await graphics.getAttribute('aria-pressed'), 'true')
  await enter(game)
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await showGamePanel(page, 'Game Explorer', explorer)
  await enter(explorer.getByRole('button', { name: 'Undo', exact: true }))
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
  } else {
    application = await launchPackaged(join(fixture, 'original-profile'))
    page = await editorPage(application, errors)
  }
  activePage = page
  if (target === 'editor') {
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
    await exerciseSaveConflict(application, reopened, saved.folder)
    console.log('Game Package A: Setup, Settings, preview FPS and tick, lower-dock Content Library migration, visibility and imported thumbnail, native Game folders, keyboard at 200%, dependency Undo/Redo, 2D composition, reopen and save conflict passed.')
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
