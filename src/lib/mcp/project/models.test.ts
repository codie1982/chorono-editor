import { expect, it } from 'vitest'
import { initHistory } from '../../editor/history'
import { modelBoxScene } from '../../model3d/__tests__/modelBoxScene'
import { fakeEditor } from '../__tests__/support/fakeEditor'

it('keeps independent 2D boxes, library links and model IDs through project commands and undo', async () => {
  const bridge = fakeEditor()
  const editor = bridge.host.editor
  const scene = modelBoxScene(0)
  scene.assets.push({ id: 'cloth', name: 'Cloth', type: 'image', url: 'data:image/png;base64,AA==' })
  scene.projectModelScenes = [{ id: 'room', name: 'Room', model3d: scene.layers[0].model3d! }]
  Object.assign(editor.getScene(), scene)
  editor.getCommittedHistory = () => initHistory(editor.getScene())
  const change = (operation: string, fields = {}) =>
    bridge.call('edit_project_3d_scene', { edit: { operation, id: 'room', ...fields } })
  try {
    const review = await bridge.rawCall('list_project_documents', { modelId: 'room' })
    expect(review.modelUsage.boxes).toMatchObject([{ sceneId: 'main', layerId: 'box', assetIds: ['mesh'] }])
    await expect(change('remove')).rejects.toThrow('Review shared boxes')
    await expect(change('link', { group: 'models', assetId: 'cloth' })).rejects.toThrow('matches')
    expect(bridge.historyLength()).toBe(0)
    await change('rename', { name: 'Garden' })
    const link = { group: 'textures', assetId: 'cloth' }
    await change('link', link)
    await change('link', link)
    const dependencies = await bridge.rawCall('get_project_dependencies', { assetId: 'cloth' })
    expect(dependencies.consumers).toMatchObject([{ kind: '3d', id: 'room', assetIds: ['mesh', 'cloth'] }])
    expect(bridge.historyLength()).toBe(2)
    const { addedProjectModelSceneIds: [copy] } = await change('duplicate')
    expect(copy).not.toBe('room')
    await change('unlink', link)
    await change('remove', { reviewedSharedBoxes: true })
    expect(editor.getScene().projectModelScenes).toMatchObject([{ id: copy, assetGroups: { textures: ['cloth'] } }])
    await bridge.call('undo')
    expect(editor.getScene().projectModelScenes?.[0]).toMatchObject({ id: 'room', name: 'Garden' })
    await bridge.call('redo')
    expect(editor.getScene().layers[0].model3d?.assetId).toBe('mesh')
    expect(editor.getScene().assets.map(item => item.id)).toEqual(['mesh', 'cloth'])
  } finally { await bridge.close() }
})
