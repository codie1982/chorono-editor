import { expect, it } from 'vitest'
import { initHistory } from '../../editor/history'
import { modelBoxScene } from '../../model3d/__tests__/modelBoxScene'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { makeAddAssetToCollectionCmd } from '../../editor/commands-import'

/** Real bridge with an existing model and two collections in one canvas. */
function fixture() {
  const bridge = fakeEditor()
  const editor = bridge.host.editor
  Object.assign(editor.getScene(), modelBoxScene(0), {
    assetCollections: [{ id: 'a', name: 'First', assetIds: ['mesh'] }, { id: 'b', name: 'Second', assetIds: [] }],
  })
  editor.getCommittedHistory = () => initHistory(editor.getScene())
  return bridge
}

it('moves only the requested membership, deduplicates calls and preserves the box and undo order', async () => {
  const bridge = fixture()
  const scene = bridge.host.editor.getScene
  const change = (operation: string, fields: object) =>
    bridge.call('edit_project_assets', { edit: { operation, assetIds: ['mesh'], ...fields } })
  const memberships = () => scene().assetCollections!.map(c => c.assetIds)
  try {
    const legacy = makeAddAssetToCollectionCmd('mesh', 'a')
    expect(legacy.undo(legacy.execute(scene()))).toBe(scene())
    const { collectionId } = await change('create', { name: 'Third' })
    expect((await bridge.rawCall('get_project_dependencies')).collections[2].id).toBe(collectionId)
    await expect(change('create', { name: 'THIRD' })).rejects.toThrow('unique')
    await expect(change('move', { fromId: 'b', collectionId })).rejects.toThrow('source collection')
    await expect(change('add', { collectionId: 'b', assetIds: ['unknown'] })).rejects.toThrow('existing')
    expect((await change('add', { collectionId })).unchanged).toBe(true)
    expect(bridge.historyLength()).toBe(1)
    await change('move', { fromId: 'a', collectionId: 'b' })
    expect(memberships()).toEqual([[], ['mesh'], ['mesh']])
    await change('detach', { collectionId })
    expect(memberships()).toEqual([[], ['mesh'], []])
    await bridge.call('undo')
    await bridge.call('undo')
    expect(memberships()).toEqual([['mesh'], [], ['mesh']])
    await bridge.call('redo')
    expect(memberships()).toEqual([[], ['mesh'], ['mesh']])
    expect(scene().layers[0].model3d?.assetId).toBe('mesh')
  } finally { await bridge.close() }
})

it('exposes the same validated membership operation to QuickJS without enabling project deletion', async () => {
  const bridge = fixture()
  const editor = bridge.host.editor
  try {
    const plan = await bridge.call('run_script', { dryRun: true, code: `
      const id = scene.editAssetCollection({operation:'create',name:'Gallery',assetIds:['mesh']})
      scene.editAssetCollection({operation:'move',fromId:'a',collectionId:id,assetIds:['mesh']})
      scene.assetCollections[2].assetIds.length = 0
    ` })
    expect(editor.getScene().assetCollections).toHaveLength(2)
    await bridge.rawCall('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
    expect(editor.getScene().assetCollections?.map(c => c.assetIds)).toEqual([[], [], ['mesh']])
    await expect(bridge.call('run_script', { dryRun: true,
      code: "scene.editAssetCollection({operation:'remove', assetIds:['mesh']})" })).rejects.toThrow(/collection operation/)
    await bridge.call('undo')
    expect(editor.getScene().assetCollections).toHaveLength(2)
  } finally { await bridge.close() }
})
