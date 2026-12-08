import assert from 'node:assert/strict'
import { readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { build } from 'esbuild'
import { openHudFile } from './hud-smoke.mjs'

const entry = { id: 'finish-course', name: 'Finish Course' }
const chosenSpawn = { id: 'garden-gate', name: 'Garden Gate', x: 320, y: 270 }
const loadingName = 'Course Loading'
const resultName = 'Course Result'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const uiAction = (scope, action) => scope.locator(`button[data-game-ui-action="${action}"]`)

/** Reuse a portable engineering fixture with an independently known player
 * pose and reachable interaction. Screen and entry choices are authored below. */
async function openFlowFixture({ application, page, fixture, chooseCommand, enter, dismissToasts }) {
  const output = join(fixture, 'flow-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/pause-fixture.ts'],
    outfile: output, logOverride: { 'empty-import-meta': 'silent' } })
  const { portable, ids } = createRequire(import.meta.url)(output).makePauseEditorFixture()
  const project = portable.editorSession.gameWorkspace.present
  const [source] = project.levels
  const [game] = project.games
  const target = { ...source, ...entry, spawns: [{ ...source.spawns[0], x: 80 }, chosenSpawn],
    entities: source.entities.map(entity => ({ ...entity, id: entity.id === ids.player ? 'finish-player' : 'finish-marker' })),
    behaviors: [{ entityId: 'finish-marker', graphId: 'finish-flow' }],
  }
  project.levels = [source, target]
  project.games = [{ ...game, name: 'Game Flow acceptance', levelIds: [source.id, entry.id] }]
  project.behaviorGraphs.push({ id: 'finish-flow', version: 2, name: 'Finish course', entries: { interact: 'win' },
    nodes: [{ id: 'win', type: 'finishGame', outcome: 'won' }], dataNodes: [], dataLinks: [] })
  const path = join(fixture, 'flow-fixture.chorono.json')
  await writeFile(path, JSON.stringify(portable))
  const release = button(page, 'Close release notes')
  await page.addLocatorHandler(release, () => release.press('Enter'))
  await enter(button(page, 'Open editor'))
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1440, 900))
  await openHudFile(page, path, { chooseCommand, enter })
  await dismissToasts(page)
}

/** Add a screen and its Flow buttons using the native authoring controls. */
async function authorScreen({ page, enter, editField }, name, role, actions) {
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  await enter(button(library.getByRole('navigation', { name: 'Content Library sources', exact: true }), 'UI'))
  await enter(button(library.getByRole('group', { name: 'Content Library actions', exact: true }), 'Add'))
  await enter(page.getByRole('menuitem', { name: 'UI Screen', exact: true }))
  const create = page.getByRole('dialog', { name: 'New UI Screen', exact: true })
  await field(create, 'Screen name').fill(name)
  await combo(create, 'Screen role').selectOption(role)
  await enter(button(create, 'Create Screen'))
  const dialog = page.getByRole('dialog', { name: 'UI Screen', exact: true })
  const inspector = dialog.getByRole('complementary', { name: 'UI Screen Inspector', exact: true })
  for (const [action, label, y] of actions) {
    await enter(button(dialog, 'Add Button'))
    await field(inspector, 'Button label').fill(label)
    await field(inspector, 'Button label').press('Tab')
    await editField(inspector, 'Width', 350)
    await editField(inspector, 'Y offset', y)
    await combo(inspector, 'On activate').selectOption(action)
  }
  await enter(button(dialog, 'Close'))
  await dialog.waitFor({ state: 'hidden' })
}

/** Observe the real authored screen before its short asynchronous load
 * completes. The first visit exercises the same button the user can click. */
async function observeLoading(page, viewport) {
  await viewport.evaluate(node => {
    const observed = { screens: [], cancelled: false }
    window.gameFlowSmokeObserved = observed
    const observer = new MutationObserver(() => {
      const controls = node.querySelector('[data-game-ui-controls="loading"]')
      const action = controls?.querySelector('[data-game-ui-action="cancelLoad"]:enabled')
      if (!action || observed.screens.at(-1)?.control === action) return
      observed.screens.push({ name: controls.getAttribute('aria-label'), control: action })
      if (observed.cancelled) return
      observed.cancelled = true
      action.click()
    })
    observer.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-game-ui-controls', 'disabled'] })
    window.gameFlowSmokeStopObserving = () => observer.disconnect()
  })
  return async () => page.evaluate(() => {
    window.gameFlowSmokeStopObserving()
    return { cancelled: window.gameFlowSmokeObserved.cancelled, screens: window.gameFlowSmokeObserved.screens.map(screen => screen.name) }
  })
}

/** Read the single test-created slot from the isolated profile before
 * introducing truncated JSON. No external checkpoint directory is used. */
async function nativeSlotPath(application, fixture) {
  const profile = await realpath(await application.evaluate(({ app }) => app.getPath('userData')))
  assert.equal(profile, await realpath(join(fixture, 'original-profile')))
  const directory = join(profile, 'Game Checkpoints')
  const heads = (await readdir(directory)).filter(name => /^[a-f0-9]{64}\.json$/.test(name))
  assert.equal(heads.length, 1)
  return join(directory, heads[0])
}

/** Verify authored Startup & Flow, actual gameplay result, three slot states,
 * explicit disk recovery and portable source persistence in the packaged editor. */
export async function verifyEditorFlowSlots(api) {
  const { application, page, fixture, directory, chooseCommand, enter, capture, saveProject, dismissToasts } = api
  await openFlowFixture(api)
  await authorScreen(api, loadingName, 'loading', [['cancelLoad', 'Cancel Course Loading', 90]])
  await authorScreen(api, resultName, 'result', [['retryGame', 'Retry Course', 90], ['mainMenu', 'Back to Main Menu', 200]])
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Startup & Flow'))
  await combo(settings, 'Loading screen').selectOption({ label: loadingName })
  await combo(settings, 'Result screen').selectOption({ label: resultName })
  await combo(settings, 'Runtime entry level').selectOption(entry.id)
  await combo(settings, 'Runtime entry spawn').selectOption(chosenSpawn.id)
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  await capture(application, page, directory, '01-flow-settings.png')
  await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  const savePath = join(fixture, 'authored-flow.chorono.json')
  const workspace = (await saveProject(application, page, savePath)).editorSession.gameWorkspace
  const game = workspace.present.games[0]
  assert.deepEqual([game.entryFlow.loadLevel.levelId, game.entryFlow.loadLevel.spawnId], [entry.id, chosenSpawn.id])
  assert.equal(workspace.present.uiScreens.find(screen => screen.id === game.settings.loadingScreenId)?.name, loadingName)
  assert.equal(workspace.present.uiScreens.find(screen => screen.id === game.settings.resultScreenId)?.name, resultName)
  await dismissToasts(page)

  const viewport = page.getByRole('region', { name: 'Game viewport', exact: true })
  const status = viewport.getByLabel('Game preview status')
  const input = viewport.getByRole('group', { name: 'Game input viewport', exact: true })
  const play = button(viewport, 'Play Game')
  const slot = combo(viewport, 'Checkpoint slot')
  const check = viewport.getByRole('status', { name: 'Preview checkpoint status', exact: true })
  const stopObserving = await observeLoading(page, viewport)
  const waitForSpawn = async () => {
    await status.getByText('Running instance', { exact: true }).waitFor()
    await page.waitForFunction(({ node, x, y }) => Number(node.dataset.gamePlayerX) === x && Number(node.dataset.gamePlayerY) === y,
      { node: await input.elementHandle(), x: chosenSpawn.x, y: chosenSpawn.y })
  }
  await enter(play)
  await page.waitForFunction(() => window.gameFlowSmokeObserved.cancelled)
  await page.waitForFunction(node => !node.disabled, await play.elementHandle())
  assert.equal(await input.getAttribute('data-game-tick'), null)
  await enter(play)
  await waitForSpawn()
  assert.deepEqual(await slot.locator('option').evaluateAll(options => options.map(option => option.value)), ['main', 'slot-2', 'slot-3'])
  await slot.selectOption('slot-2')
  const save = button(viewport, 'Save Checkpoint')
  const saveCheckpoint = async () => {
    await enter(save)
    await viewport.getByText('Checkpoint saved.', { exact: true }).waitFor()
    await page.waitForFunction(node => !node.disabled, await save.elementHandle())
  }
  await saveCheckpoint()
  const head = await nativeSlotPath(application, fixture)
  const first = JSON.parse(await readFile(head, 'utf8'))
  assert.equal(first.committedGeneration, 1)
  const firstTick = JSON.parse(first.current.payload).tick
  await page.waitForFunction(({ node, tick }) => Number(node.dataset.gameTick) > tick + 1,
    { node: await input.elementHandle(), tick: firstTick })
  await saveCheckpoint()
  const saved = JSON.parse(await readFile(head, 'utf8'))
  assert.equal(saved.committedGeneration, 2)
  assert.ok(JSON.parse(saved.current.payload).tick > firstTick)
  assert.deepEqual(saved.backup, first.current)
  const previous = JSON.parse(saved.backup.payload)
  assert.deepEqual([previous.levelId, previous.spawnId], [entry.id, chosenSpawn.id])

  await input.focus()
  await page.keyboard.down('ArrowRight')
  try { await page.waitForFunction(node => Number(node.dataset.gamePlayerX) > 350, await input.elementHandle()) }
  finally { await page.keyboard.up('ArrowRight') }
  await input.press('e')
  const result = viewport.getByRole('dialog', { name: resultName, exact: true })
  await status.getByText('Result · Game won', { exact: true }).waitFor()
  await capture(application, page, directory, '02-result.png')
  await enter(uiAction(result, 'retryGame'))
  await waitForSpawn()
  await writeFile(head, '{"committedGeneration":')
  await input.press('e')
  await enter(uiAction(result, 'mainMenu'))
  const menu = viewport.getByRole('group', { name: 'Main Menu', exact: true })
  const continueButton = button(menu, 'Continue')
  await slot.selectOption('slot-3')
  await check.filter({ hasText: /^No checkpoint yet\.$/ }).waitFor()
  assert.equal(await continueButton.isDisabled(), true)
  await slot.selectOption('slot-2')
  await check.filter({ hasText: /previous verified save is available/ }).waitFor()
  assert.equal(await continueButton.isDisabled(), true)
  await capture(application, page, directory, '03-recover-previous.png')
  await enter(button(viewport, 'Recover Previous'))
  await check.filter({ hasText: /^Checkpoint available\.$/ }).waitFor()
  await page.waitForFunction(node => !node.disabled, await continueButton.elementHandle())
  const recovered = JSON.parse(await readFile(head, 'utf8'))
  assert.equal(recovered.committedGeneration, 3)
  assert.deepEqual(JSON.parse(recovered.current.payload), previous)
  await enter(continueButton)
  await waitForSpawn()
  await capture(application, page, directory, '04-continued-spawn.png')
  const loading = await stopObserving()
  assert.equal(loading.cancelled, true)
  assert.deepEqual(loading.screens, Array(4).fill(loadingName))
  await enter(button(viewport, 'Stop'))
  await dismissToasts(page)
  await openHudFile(page, savePath, { chooseCommand, enter })
  await dismissToasts(page)
  const reopenedPath = join(fixture, 'reopened-flow.chorono.json')
  const reopened = (await saveProject(application, page, reopenedPath)).editorSession.gameWorkspace
  assert.deepEqual(reopened, workspace)
  return { entry: entry.id, spawn: chosenSpawn, loading, result: 'won', retryRestoresSpawn: true, slots: 3,
    emptySlotDisablesContinue: true, damagedHeadDisablesContinue: true, recoveredTick: previous.tick,
    committedGeneration: recovered.committedGeneration, sourceReopened: true }
}
