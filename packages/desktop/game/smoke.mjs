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
  const create = workspace.getByRole('button', { name: 'Create level', exact: true })
  await tabTo(page, create)
  await page.keyboard.press('Enter')
  const newLevel = page.getByRole('dialog', { name: 'New level', exact: true })
  await newLevel.getByRole('textbox', { name: 'Level name', exact: true }).press('Enter')

  const explorer = workspace.getByRole('complementary', { name: 'Game explorer', exact: true })
  const inspector = workspace.getByRole('complementary', { name: 'Inspector', exact: true })
  const sceneObject = name => explorer.getByRole('button', { name, exact: true })
  const componentSelect = inspector.getByRole('combobox', { name: 'Component to add', exact: true })
  const addComponent = inspector.getByRole('button', { name: 'Add component', exact: true })
  const collider = inspector.getByRole('textbox', { name: 'Collider width', exact: true })
  const speed = inspector.getByRole('textbox', { name: 'Player speed', exact: true })
  await sceneObject('Level 1').waitFor()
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
  await enter(transport.getByRole('button', { name: 'Pause', exact: true }))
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

/** Check the source provenance captured by the saved history, including the exact atomic dependency step. */
function verifySavedStarter(data) {
  assert.equal(data.editorSession.version, 3)
  const game = data.editorSession.gameWorkspace
  assert.equal(game.present.levels.length, 1)
  const [level] = game.present.levels
  assert.equal(level.id, game.activeLevelId)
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

/** Reopen with no local recovery, then use the ordinary portable save to inspect the reopened in-memory source. */
async function reopenFolder(application, page, folder, expected) {
  const releaseNotes = page.getByRole('button', { name: 'Close release notes' })
  await page.addLocatorHandler(releaseNotes, () => releaseNotes.press('Enter'))
  await chooseNativeFolder(application, folder)
  const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await enter(center.getByRole('button', { name: 'Open Project Folder…', exact: true }))
  await center.waitFor({ state: 'hidden' })
  if (await releaseNotes.isVisible()) await releaseNotes.press('Enter')
  const mode = page.getByRole('navigation', { name: 'Editor mode' })
  const gameTab = mode.getByRole('button', { name: 'Game', exact: true })
  await gameTab.click({ trial: true })
  await enter(gameTab)
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await explorer.getByRole('button', { name: 'Player', exact: true }).waitFor()
  assert.equal(await explorer.getByRole('button', { name: 'Wall', exact: true }).count(), 2)
  const reopened = await saveProject(application, page, join(fixture, 'reopened.chorono.json'))
  assert.deepEqual(reopened.editorSession.gameWorkspace, expected)
  await page.screenshot({ path: join(screenshots, 'editor-A-reopened.png') })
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
    const saved = await saveFolder(application, page)
    const expected = verifySavedStarter(saved.data)
    await application.close()
    application = undefined
    application = await launchPackaged(join(fixture, 'reopened-profile'))
    const reopened = await editorPage(application, errors)
    activePage = reopened
    await reopenFolder(application, reopened, saved.folder, expected)
    await exerciseCompositionSource(reopened)
    await exerciseSaveConflict(application, reopened, saved.folder)
    console.log('Game Package A: keyboard at 200%, one dependency Undo/Redo, composition drag/open, folder reopen and save conflict passed.')
  } else if (target === 'editor-web') {
    await authorStarterLevel(page)
    console.log('Game Package A: browser-host authoring and one dependency Undo/Redo passed. Native folder operations are covered by editor.')
  } else {
    await page.getByRole('status').filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
    assert.match(page.url(), /^chorono-game:/)
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('status').filter({ hasText: 'Courtyard' }).waitFor()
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
