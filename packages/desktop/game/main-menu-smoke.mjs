import assert from 'node:assert/strict'
import { join } from 'node:path'

const name = 'Main Menu Authoring Smoke'
const menuName = 'Trail Menu'
const editorLevel = 'Editor Stage'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const field = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const select = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const library = page => page.getByRole('region', { name: 'Content Library', exact: true })
const folders = page => library(page).getByRole('navigation', { name: 'Content Library sources', exact: true })
const editorMode = page => button(page.getByRole('navigation', { name: 'Editor mode', exact: true }), 'Game')
const viewport = page => page.getByRole('region', { name: 'Game viewport', exact: true })
const transport = page => viewport(page).getByRole('group', { name: 'Game preview controls', exact: true })
const previewMenu = page => viewport(page).getByRole('dialog', { name: menuName, exact: true })
const screenEditor = page => page.getByRole('dialog', { name: 'UI Screen', exact: true })
const checkpointStatus = page => viewport(page).getByRole('status', { name: 'Preview checkpoint status', exact: true })

/** Use the existing shipped artwork as one imported Game definition, then
 * place it twice through the UI Screen workbench and edit separate actions. */
async function authorMenu(page, enter, editField) {
  const assets = library(page)
  await enter(button(folders(page), '2D Motion'))
  await assets.getByRole('list', { name: 'Folder contents' }).getByRole('button', { name: /^chorono-demo Folder/ }).click()
  await assets.getByRole('button', { name: /^Chorono mark 2D Motion layer/ }).click()
  await enter(button(assets, 'Import to Game'))
  const card = assets.getByRole('button', { name: /^Chorono mark Object definition/ })
  await card.waitFor()
  const key = await card.getAttribute('data-library-item')
  assert.match(key ?? '', /^definition\/.+/)
  const assetId = key.slice('definition/'.length)
  await enter(button(folders(page), 'UI'))
  await enter(button(assets.getByRole('group', { name: 'Content Library actions', exact: true }), 'Add'))
  await enter(page.getByRole('menuitem', { name: 'UI Screen', exact: true }))
  const create = page.getByRole('dialog', { name: 'New UI Screen', exact: true })
  await field(create, 'Screen name').fill(menuName)
  await select(create, 'Screen role').selectOption('main-menu')
  await enter(button(create, 'Create Screen'))
  const dialog = screenEditor(page)
  await dialog.waitFor()
  const inspector = dialog.getByRole('complementary', { name: 'UI Screen Inspector', exact: true })
  const identifiers = []
  for (const [action, label, y] of [['startGame', 'Start Game', 62], ['continueGame', 'Continue', 194]]) {
    await enter(button(dialog, 'Add Imported Button'))
    await select(dialog, 'Button artwork').selectOption(assetId)
    await enter(button(dialog, 'Place as Button'))
    const selection = dialog.locator('[data-ui-hierarchy-id][aria-pressed="true"]')
    identifiers.push(await selection.getAttribute('data-ui-hierarchy-id'))
    await editField(inspector, 'Layer name', label)
    await editField(inspector, 'Accessible name', label)
    await field(inspector, 'Button label').fill(label)
    await field(inspector, 'Button label').press('Tab')
    for (const [key, value] of [['Width', 280], ['Height', 96], ['X offset', 60], ['Y offset', y]]) {
      await editField(inspector, key, value)
    }
    await select(inspector, 'On activate').selectOption(action)
  }
  await enter(button(dialog, 'Undo'))
  assert.equal(await select(inspector, 'On activate').inputValue(), '')
  await enter(button(dialog, 'Redo'))
  assert.equal(await select(inspector, 'On activate').inputValue(), 'continueGame')
  assert.ok(identifiers[0] && identifiers[1] && identifiers[0] !== identifiers[1])
  // Source-specific pixel from the shipped demo. Its unrelated objects stay outside Solo.
  const canvases = dialog.locator('[data-game-ui-screen-element] canvas')
  await page.waitForFunction(elements => elements.length === 2 && elements.every(canvas => {
    const context = canvas.getContext('2d')
    const color = context.getImageData(58, 49, 1, 1).data
    return color.join(',') === '67,95,213,255' && context.getImageData(540, 145, 1, 1).data[3] === 0
  }), await canvases.elementHandles())
  await enter(button(dialog, 'Close'))
  return { assetId, buttonIds: identifiers }
}

/** Set the startup route through the same settings source used by Play Game.
 * Optionally start through the saved Flow instead of the viewport transport. */
async function configureMenu(page, chooseCommand, enter, { assign, entry, play }) {
  await chooseCommand(page, 'Game', 'Game Settings…')
  const settings = page.getByRole('dialog', { name: 'Game Settings', exact: true })
  await enter(button(settings, 'Startup & Flow'))
  const menu = select(settings, 'Main Menu screen')
  if (assign) await menu.selectOption({ label: menuName })
  if (entry) await select(settings, 'Runtime entry level').selectOption({ label: entry })
  const screenId = await menu.inputValue()
  assert.ok(screenId)
  await enter(button(settings, 'Apply'))
  await settings.getByText('Settings applied.', { exact: true }).waitFor()
  if (play) {
    await enter(button(settings, 'Open Flow'))
    await enter(button(settings, 'Play Flow'))
  } else await enter(button(settings, 'Cancel'))
  await settings.waitFor({ state: 'hidden' })
  return screenId
}

/** Prove a real authoring-to-checkpoint roundtrip. The second entry points
 * to a different level so only a valid Continue can return to Level 1. */
export async function authorAndVerifyMainMenu({ application, page, directory, fixture, enter, chooseCommand, runGameSetup,
  editField, saveProject, usePortraitPreview, capture, dismissToasts }) {
  const notes = button(page, 'Close release notes')
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
  await enter(button(page, 'Open editor'))
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1440, 900))
  await enter(editorMode(page))
  await runGameSetup(page, name, { landscapeProfile: true })
  const explorer = page.getByRole('complementary', { name: 'Game explorer', exact: true })
  await enter(button(explorer, 'Add player'))
  await enter(button(explorer, 'Level properties'))
  const levelInspector = page.getByRole('complementary', { name: 'Inspector', exact: true })
  await enter(button(levelInspector, 'Add spawn point'))
  await enter(button(explorer, 'Create level'))
  const levelDialog = page.getByRole('dialog', { name: 'New level', exact: true })
  await field(levelDialog, 'Level name').fill(editorLevel)
  await enter(button(levelDialog, 'Create level'))
  await viewport(page).getByText(editorLevel, { exact: true }).waitFor()

  const ids = await authorMenu(page, enter, editField)
  ids.screenId = await configureMenu(page, chooseCommand, enter, { assign: true, play: true })
  const status = viewport(page).getByLabel('Game preview status')
  const checkpoint = checkpointStatus(page)
  await checkpoint.filter({ hasText: /^No checkpoint yet\.$/ }).waitFor()
  const menu = previewMenu(page)
  assert.equal(await button(menu, 'Continue').isDisabled(), true)
  assert.equal(await status.getByText('Running instance', { exact: true }).count(), 0)
  await capture(application, page, directory, '01-empty-checkpoint-landscape.png')
  await enter(button(menu, 'Start Game'))
  await status.getByText('Running instance', { exact: true }).waitFor()
  await viewport(page).getByText('Level 1', { exact: true }).waitFor()
  await enter(button(transport(page), 'Save Checkpoint'))
  await viewport(page).getByText('Checkpoint saved.', { exact: true }).waitFor()
  await enter(button(transport(page), 'Stop'))
  await viewport(page).getByText(editorLevel, { exact: true }).waitFor()

  await configureMenu(page, chooseCommand, enter, { entry: editorLevel })
  await usePortraitPreview(page, enter)
  await enter(button(transport(page), 'Play Game'))
  await checkpoint.filter({ hasText: /^Checkpoint available\.$/ }).waitFor()
  assert.equal(await button(menu, 'Continue').isEnabled(), true)
  await status.getByText('1080 × 1920', { exact: true }).waitFor()
  await capture(application, page, directory, '02-continue-portrait.png')
  await button(menu, 'Continue').click()
  await status.getByText('Running instance', { exact: true }).waitFor()
  await viewport(page).getByText('Level 1', { exact: true }).waitFor()
  await capture(application, page, directory, '03-restored-level.png')
  await enter(button(transport(page), 'Stop'))
  await dismissToasts(page)
  const workspace = (await saveProject(application, page, join(fixture, 'main-menu-authored.chorono.json'))).editorSession.gameWorkspace
  const screen = workspace.present.uiScreens.find(item => item.id === ids.screenId)
  assert.equal(workspace.present.games[0].settings.mainMenuScreenId, ids.screenId)
  assert.deepEqual(screen.elements.map(({ id, visualDefinitionId, action }) => ({ id, visualDefinitionId, action })), [
    { id: ids.buttonIds[0], visualDefinitionId: ids.assetId, action: 'startGame' },
    { id: ids.buttonIds[1], visualDefinitionId: ids.assetId, action: 'continueGame' },
  ])
  assert.equal(workspace.present.definitions.filter(item => item.id === ids.assetId).length, 1)
  assert.equal(workspace.present.levels.find(item => item.id === workspace.present.games[0].entryLevelId).name, editorLevel)
  return { ids, workspace, projectName: name }
}

/** Reopen the native folder in an empty editor profile. The screen and
 * actions survive, while checkpoints stay scoped to the preview profile. */
export async function verifyReopenedMainMenu({ application, page, folder, fixture, workspace, enter, chooseNativeFolder, saveProject }) {
  const notes = button(page, 'Close release notes')
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
  await chooseNativeFolder(application, folder)
  const center = page.getByRole('dialog', { name: 'Chorono Projects', exact: true })
  await enter(button(center, 'Open Project Folder…'))
  await center.waitFor({ state: 'hidden' })
  if (await editorMode(page).getAttribute('aria-pressed') !== 'true') await enter(editorMode(page))
  await enter(button(viewport(page), 'Game Preview'))
  await enter(button(transport(page), 'Play Game'))
  const menu = previewMenu(page)
  await button(menu, 'Start Game').waitFor()
  await checkpointStatus(page).filter({ hasText: /^No checkpoint yet\.$/ }).waitFor()
  assert.equal(await button(menu, 'Continue').isDisabled(), true)
  await enter(button(transport(page), 'Stop'))
  const roundtrip = (await saveProject(application, page, join(fixture, 'main-menu-reopened.chorono.json'))).editorSession.gameWorkspace
  assert.deepEqual(roundtrip, workspace)
}
