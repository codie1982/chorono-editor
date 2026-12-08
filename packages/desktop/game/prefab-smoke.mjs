import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

const prefabName = 'Relay Kit'
const firstInstance = 'Relay A'
const secondInstance = 'Relay B'
const newMember = 'Status beacon'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const row = (explorer, id) => explorer.locator(`[data-game-actor-row=${JSON.stringify(id)}]`)
const explorerOf = page => page.getByRole('complementary', { name: 'Game explorer', exact: true })
const inspectorOf = page => page.getByRole('complementary', { name: 'Inspector', exact: true })

/** Open the real portable project through the editor's normal file picker. */
async function openPrefabProject({ page, enter, chooseCommand, dismissToasts }, path) {
  const notes = button(page, 'Close release notes')
  await page.addLocatorHandler(notes, () => notes.press('Enter'))
  await enter(button(page, 'Open editor'))
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), chooseCommand(page, 'File', 'Open Scene JSON…')])
  await picker.setFiles(path)
  await page.getByText(`Loaded scene from ${basename(path)}`, { exact: true }).waitFor()
  await dismissToasts(page)
  await enter(button(page.getByRole('navigation', { name: 'Editor mode', exact: true }), 'Game'))
}

/** Read independent hierarchy edges and graph targets from the saved Level.
 * A placement owns its own transform, child IDs and internal references. */
function checkInstance(project, levelId, prefabId, rootId, externalId, ids, memberAdded) {
  const level = project.levels.find(item => item.id === levelId)
  const root = level.entities.find(item => item.id === rootId)
  const members = level.entities.filter(item => item.prefabMember?.rootId === rootId)
  assert.equal(root?.prefabMember?.prefabId, prefabId)
  assert.equal(members.length, memberAdded ? 4 : 3)
  const plate = members.find(item => item.name === 'Relay plate')
  const sensor = members.find(item => item.name === 'Relay sensor')
  assert.equal(plate?.parentId, rootId)
  assert.equal(sensor?.parentId, plate.id)
  if (memberAdded) {
    const beacon = members.find(item => item.name === newMember)
    assert.equal(beacon?.parentId, rootId)
    assert.deepEqual(beacon.transform, { x: 20, y: 40, scaleX: 1, scaleY: 1, rotation: 0 })
  }
  const binding = level.behaviors.find(item => item.entityId === sensor.id)
  const graph = project.behaviorGraphs.find(item => item.id === binding?.graphId)
  const collider = plate.components.find(item => item.type === 'boxCollider2d')
  assert.equal(graph?.nodes.find(node => node.id === ids.insideNode)?.switchId, plate.id)
  assert.equal(graph?.nodes.find(node => node.id === ids.outsideNode)?.switchId, externalId)
  assert.ok(collider?.id)
  return { rootId, plateId: plate.id, sensorId: sensor.id, graphId: graph.id, colliderId: collider.id }
}

/** Build a Prefab through the signed editor, update two linked placements and
 * prove the one-command history boundaries for the update and viewport Clone. */
export async function verifyEditorPrefab(controls) {
  const { application, page, fixture, directory, enter, editField, saveProject, dismissToasts,
    selectComponent, componentNumber, addNamedSceneActor, openSceneTool, capture } = controls
  const bundle = join(fixture, 'prefab-fixture.cjs')
  await build({ bundle: true, platform: 'node', format: 'cjs', entryPoints: ['packages/desktop/game/prefab-fixture.ts'],
    outfile: bundle, logOverride: { 'empty-import-meta': 'silent' } })
  const { makePrefabEditorFixture } = createRequire(import.meta.url)(bundle)
  const { portable, ids } = makePrefabEditorFixture()
  const initialPath = join(fixture, 'prefab-source.chorono.json')
  await writeFile(initialPath, JSON.stringify(portable))
  const window = await application.browserWindow(page)
  await window.evaluate(native => native.setContentSize(1440, 900))
  await openPrefabProject(controls, initialPath)
  const explorer = explorerOf(page)
  const inspector = inspectorOf(page)
  const library = page.getByRole('region', { name: 'Content Library', exact: true })
  const actions = library.getByRole('group', { name: 'Selected asset actions', exact: true })
  const undo = button(explorer, 'Undo')
  const redo = button(explorer, 'Redo')
  const rootRow = row(explorer, ids.root)
  const read = async (label, folder = fixture) => {
    const saved = await saveProject(application, page, join(folder, `${label}.chorono.json`))
    await dismissToasts(page)
    return saved.editorSession.gameWorkspace
  }

  await enter(rootRow)
  await enter(button(inspector, 'Create prefab…'))
  const dialog = page.getByRole('dialog', { name: 'New prefab', exact: true })
  await dialog.getByRole('textbox', { name: 'Prefab name', exact: true }).fill(prefabName)
  await capture(application, page, directory, '01-create-prefab.png')
  await enter(button(dialog, 'Create prefab'))
  await Promise.race([
    dialog.waitFor({ state: 'hidden' }),
    dialog.locator('[role="alert"]').waitFor().then(async () => {
      const details = await page.locator('[role="alert"], [role="status"]').allTextContents()
      assert.fail(`The Prefab creation command was rejected. ${details.join(' | ')}`)
    }),
  ])
  const card = library.getByRole('list', { name: 'Folder contents', exact: true })
    .getByRole('button', { name: new RegExp(`^${prefabName}\\s+Prefab`) })
  await card.waitFor()
  await card.click()
  await capture(application, page, directory, '02-prefab-library.png')
  const captured = await read('prefab-captured')
  const [asset] = captured.present.prefabs
  assert.equal(asset.name, prefabName)
  assert.equal(asset.sourceRootId, ids.root)
  assert.equal(asset.members.length, 3)
  assert.equal(captured.past.length, 1, 'Capture should be one project command.')
  await enter(undo)
  await card.waitFor({ state: 'hidden' })
  assert.deepEqual((await read('prefab-undo-capture')).present, portable.editorSession.gameWorkspace.present)
  await enter(redo)
  await card.waitFor()
  assert.deepEqual((await read('prefab-redo-capture')).present, captured.present)
  await card.click()

  await enter(button(actions, 'Place in level'))
  await editField(inspector, 'Object name', firstInstance)
  await editField(inspector, 'X', 300)
  const stage = page.getByRole('region', { name: 'Game viewport', exact: true }).locator('[data-panning]')
  await card.dragTo(stage)
  await page.waitForFunction(() => document.querySelectorAll('[data-game-actor-row]').length === 10)
  await editField(inspector, 'Object name', secondInstance)
  await editField(inspector, 'X', 480)
  const placements = await read('prefab-placed')
  const roots = placements.present.levels[0].entities
  const first = checkInstance(placements.present, ids.level, asset.id, roots.find(item => item.name === firstInstance).id, ids.outside, ids, false)
  const second = checkInstance(placements.present, ids.level, asset.id, roots.find(item => item.name === secondInstance).id, ids.outside, ids, false)
  assert.notEqual(first.plateId, second.plateId)
  assert.notEqual(first.graphId, second.graphId)
  assert.notEqual(first.colliderId, second.colliderId)

  const selectPlate = async (id, width, height) => {
    await enter(row(explorer, id))
    await selectComponent(inspector, 'Box collider')
    await componentNumber(page, inspector, 'Collider width', width)
    await componentNumber(page, inspector, 'Collider height', height)
  }
  await selectPlate(first.plateId, 48, 24)
  await editField(inspector, 'Collider width', 73)
  await card.click()
  await enter(button(actions, 'Open source'))
  await rootRow.and(explorer.locator('[data-primary="true"]')).waitFor()
  await selectPlate(ids.plate, 48, 24)
  await editField(inspector, 'Collider width', 64)
  await editField(inspector, 'Collider height', 31)
  await addNamedSceneActor(page, explorer, newMember)
  await inspector.getByRole('combobox', { name: 'Parent', exact: true }).selectOption(ids.root)
  await editField(inspector, 'X', 20)
  await editField(inspector, 'Y', 40)
  const beforeUpdate = await read('prefab-before-update')
  await enter(rootRow)
  await enter(button(inspector, 'Update prefab'))
  await checkUpdatedInstances()
  const updated = await read('prefab-updated')
  assert.equal(updated.past.length, beforeUpdate.past.length + 1)
  assert.equal(updated.present.prefabs[0].revision, asset.revision + 1)
  for (const [placement, x] of [[first, 300], [second, 480]]) {
    const instance = checkInstance(updated.present, ids.level, asset.id, placement.rootId, ids.outside, ids, true)
    assert.equal(instance.plateId, placement.plateId, 'A source revision preserves existing member IDs.')
    assert.equal(instance.sensorId, placement.sensorId)
    assert.equal(instance.colliderId, placement.colliderId)
    assert.equal(updated.present.levels[0].entities.find(item => item.id === placement.rootId).transform.x, x)
  }
  await capture(application, page, directory, '03-prefab-local-override.png')
  await enter(undo)
  assert.deepEqual((await read('prefab-undo-update')).present, beforeUpdate.present)
  await enter(redo)
  assert.deepEqual((await read('prefab-redo-update')).present, updated.present)

  await enter(row(explorer, first.rootId))
  const rail = page.locator('[data-game-scene-tools]')
  const clone = await openSceneTool(page, rail, 'Clone')
  await enter(button(clone, 'Apply'))
  await clone.waitFor({ state: 'hidden' })
  const cloned = await read('prefab-cloned')
  const cloneRoot = cloned.present.levels[0].entities.find(item => item.name === `${firstInstance} copy`)
  assert.ok(cloneRoot)
  assert.equal(cloneRoot.transform.x, 324)
  const copy = checkInstance(cloned.present, ids.level, asset.id, cloneRoot.id, ids.outside, ids, true)
  assert.notEqual(copy.plateId, first.plateId)
  assert.notEqual(copy.sensorId, first.sensorId)
  assert.notEqual(copy.graphId, first.graphId)
  assert.notEqual(copy.colliderId, first.colliderId)
  assert.equal(cloned.past.length, updated.past.length + 1)
  await selectPlate(copy.plateId, 73, 31)
  await capture(application, page, directory, '04-prefab-clone.png')
  await enter(undo)
  assert.deepEqual((await read('prefab-undo-clone')).present, updated.present)
  await enter(redo)
  const saved = await read('prefab-acceptance', directory)
  assert.deepEqual(saved.present, cloned.present)
  return { saved, portablePath: join(directory, 'prefab-acceptance.chorono.json'), prefabId: asset.id, ids,
    placements: [first, second, copy], localWidth: 73, inheritedWidth: 64, inheritedHeight: 31 }

  async function checkUpdatedInstances() {
    await selectPlate(second.plateId, 64, 31)
    await selectPlate(first.plateId, 73, 31)
  }
}

/** Use a clean app profile to reopen the normal portable save, including its
 * project history, and inspect the preserved local and inherited fields. */
export async function verifyReopenedPrefab(controls, authored) {
  const { application, page, fixture, directory, enter, saveProject, capture, selectComponent, componentNumber } = controls
  await openPrefabProject(controls, authored.portablePath)
  const roundtrip = await saveProject(application, page, join(fixture, 'prefab-roundtrip.chorono.json'))
  assert.deepEqual(roundtrip.editorSession.gameWorkspace, authored.saved)
  const explorer = explorerOf(page)
  const inspector = inspectorOf(page)
  for (const [index, placement] of authored.placements.entries()) {
    await enter(row(explorer, placement.plateId))
    await selectComponent(inspector, 'Box collider')
    await componentNumber(page, inspector, 'Collider width', index === 1 ? authored.inheritedWidth : authored.localWidth)
    await componentNumber(page, inspector, 'Collider height', authored.inheritedHeight)
  }
  await capture(application, page, directory, '05-prefab-reopened.png')
}
