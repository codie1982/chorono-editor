import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { fakeEditor } from './support/fakeEditor'
import { getCapabilities } from '../catalog'
import { runSafeScript } from '../sandbox'

it('binds at the displayed frame, respects preview and revision guards, and undoes a keep-pose detach atomically', async () => {
  const editor = fakeEditor()
  try {
    const layers = ['upper', 'lower', 'target'].map((id, i) => {
      const layer = newRectLayer()
      return { ...layer, id, transform: { ...layer.transform, x: i * 100, y: 0, anchorX: 0, anchorY: 0 } }
    })
    editor.replaceDocument({ ...emptyScene(), layers })
    let editingBlocked = false, targetX = 200
    editor.host.getDisplayedRig = () => ({ clock: null, editingBlocked, frame: evaluateSceneFrame(editor.host.editor.getScene(), 0,
      { baseOverrides: new Map([['layers.target.transform.x', targetX]]) }) })
    const upper = { upperLayerId: 'upper' }
    const link = { layerId: 'lower', driverLayerId: 'upper' }
    await expect(editor.rawCall('link_layer_pivots_2d', link)).rejects.toThrow()
    await editor.call('link_layer_pivots_2d', link)
    await expect(editor.call('link_layer_pivots_2d', { layerId: 'upper', driverLayerId: 'lower' })).rejects.toThrow(/cycle/)
    await editor.call('bind_two_bone_ik_2d', { ...upper, lowerLayerId: 'lower', targetLayerId: 'target' })
    targetX = 130
    const read = await editor.call('get_ik2d_diagnostics', upper)
    expect(read.chains[0].local.target.x).toBe(130)
    expect((await editor.call('get_ik2d_diagnostics', { ...upper, timeMs: 0 })).chains[0].local.target.x).toBe(200)
    const snapshot = editor.host.editor.getScene()
    const detach = { layerId: 'lower', mode: 'keepPose' }
    editingBlocked = true
    await expect(editor.call('unlink_layer_pivots_2d', detach)).rejects.toThrow(/Pause/)
    expect(editor.historyLength()).toBe(2)
    editingBlocked = false
    await editor.call('unlink_layer_pivots_2d', detach)
    const lower = editor.host.editor.getScene().layers[1]
    expect(lower.transform.x).toBeCloseTo(read.chains[0].local.elbow.x)
    expect(lower.pivotLink2d).toBeUndefined()
    expect((await editor.call('get_ik2d_diagnostics')).chains).toEqual([])
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(snapshot)
  } finally { await editor.close() }
})

it('creates a linked 2D bone and an IK target through the same native batch and revision policy', async () => {
  const editor = fakeEditor()
  try {
    editor.replaceDocument(emptyScene())
    const first = { start: { x: 20, y: 30 }, end: { x: 100, y: 30 } }
    await expect(editor.rawCall('add_rig_bone_2d', first)).rejects.toThrow()
    const [upper] = (await editor.call('add_rig_bone_2d', first)).addedLayerIds
    const endpoint = { x: 140, y: 70 }
    const addition = { name: 'add_rig_bone_2d', arguments: { start: { x: 1, y: 2 }, end: endpoint, driverId: upper } }
    const [lower] = (await editor.call('batch_actions', { actions: [addition] })).addedLayerIds
    const snapshot = editor.host.editor.getScene()
    expect(snapshot.layers.find(layer => layer.id === lower)?.pivotLink2d?.driverId).toBe(upper)
    expect(await getCapabilities('standard', { toolName: 'add_rig_ik_target_2d' })).toMatchObject({ callableInBatch: true })
    const addTarget = { name: 'add_rig_ik_target_2d', arguments: { boneIds: [lower, upper] } }
    const [target] = (await editor.call('batch_actions', { actions: [addTarget] })).addedLayerIds
    const rig = editor.host.editor.getScene()
    expect(rig.layers.find(layer => layer.id === upper)?.twoBoneIK2d).toMatchObject({ lowerId: lower, targetId: target })
    const goal = rig.layers.find(layer => layer.id === target)!
    expect(goal.transform.x + goal.transform.anchorX).toBeCloseTo(endpoint.x)
    expect(goal.transform.y + goal.transform.anchorY).toBeCloseTo(endpoint.y)
    expect((await editor.call('get_layer', { layerId: upper })).content).toContain('bone2d:')
    await expect(editor.call('replace_layer_fields', { layerId: upper,
      patch: { bone2d: { schemaVersion: 1, length: 90 } } })).rejects.toThrow(/Invalid arguments/)
    await expect(editor.call('batch_actions', { actions: [addition, addTarget] })).rejects.toThrow()
    expect(editor.host.editor.getScene()).toEqual(rig)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(snapshot)
  } finally { await editor.close() }
})

it('creates bones and a goal as QuickJS handles and treats their stored geometry as structural', async () => {
  const base = emptyScene()
  const draw = `const upper = scene.addRigBone({start:{x:0,y:0},end:{x:60,y:0}});
    const lower = scene.addRigBone({driverId:upper.id,start:{x:0,y:0},end:{x:60,y:40}});
    const target = scene.addRigIKTarget({boneIds:[lower.id,upper.id]});`
  const created = await runSafeScript(`${draw}
    scene.log(upper.get('bone2d').length, lower.get('bone2d').length, target.id);`, base)
  expect(created.commandCount).toBe(3)
  expect(created.scene.layers).toHaveLength(3)
  const [upper, lower, target] = created.scene.layers
  expect(created.logs[0]).toBe(`60 40 ${target.id}`)
  expect(upper.twoBoneIK2d).toMatchObject({ lowerId: lower.id, targetId: target.id })
  await expect(runSafeScript(`${draw} upper.patch({bone2d:{length:250}});`, base)).rejects.toThrow(/Bone geometry is static/)
})
