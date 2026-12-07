import { expect, it } from 'vitest'
import { PerspectiveCamera, Matrix4, Vector3 } from 'three'
import { addPrimitive } from '../poly/primitiveSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { editPolyModifierStack as edit } from '../stack/polyStackActions'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { emptyScene } from '../../../defaults'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { modelClipCommand } from '../../../editor/detail'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { autoNativeWeights, captureNativeBind, createNativeSkin } from './nativeSkinBinding'
import { nativeSkinInputMesh, withNativeSkin } from './nativeSkinCommands'
import { nativeSkinRecord, resolveNativeBone } from './nativeRigState'
import { removeNativeSkinBoneBranch } from './removeNativeSkinBoneBranch'
import { extendNativeSkeleton } from '../../rig/nativeSkeletonAuthoring'
import type { NativeSkinSource } from './nativeSkinSource'
import { nativeGlbGeometryNotes } from '../../render/modelGlbReport'
import { projectNativeSkeleton } from '../../inspection/projectNativeSkeleton'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import '../../../registry/bootstrap'

it('deletes a bound branch as one history command and repairs the surviving Skin rows', () => {
  const layer = newModelLayer('model', 'asset')
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const data = addPrimitive(layer.model3d!, inventory, 'box', 'shape')
  const mesh = nativeSkinInputMesh(data.modeling!.objects[0])
  const starter = createNativeSkin(mesh)
  const bones = extendNativeSkeleton([], [{ x: 0, y: 0, z: 0 }, { x: 0, y: .5, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 1.5, z: 0 }])
  const [root, branch, leaf] = bones
  const [mixed, orphan] = mesh.vertices
  const source = captureNativeBind(mesh, {
    ...starter, bones,
    weights: { [mixed.id]: [{ boneId: root.id, weight: .2 }, { boneId: branch.id, weight: .8 }],
      [orphan.id]: [{ boneId: leaf.id, weight: 1 }] },
    lockedBoneIds: [leaf.id], fkHelperBoneIds: [root.id, branch.id],
    morphs: [{ id: 'corrective', name: 'Corrective', space: 'bind', weight: .5,
      deltas: {}, driver: { boneId: leaf.id, axis: 'z', from: 0, to: 90 } }],
  })
  const scene = { ...emptyScene(), layers: [{ ...layer, model3d: withNativeSkin(data, 'shape', source) }],
    assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
  const draft = new ModelClipDraft(scene, scene.layers[0])
  const next = removeNativeSkinBoneBranch(source, branch.id)!
  expect(next.bones).toEqual([root])
  expect(next.weights).toEqual({ [mixed.id]: [{ boneId: root.id, weight: 1 }] })
  expect(next.bind.inverseBind).toEqual({ [root.id]: source.bind.inverseBind[root.id] })
  expect(next.fkHelperBoneIds).toEqual([root.id])
  expect(next.lockedBoneIds).toEqual([])
  expect(next.morphs).toEqual([{ id: 'corrective', name: 'Corrective', space: 'bind', weight: 0, deltas: {} }])
  expect(removeNativeSkinBoneBranch(source, root.id)).toBeNull()
  const command = modelClipCommand(draft, 'Delete Bone', basis => ({
    ...basis, layers: [{ ...basis.layers[0], model3d: withNativeSkin(basis.layers[0].model3d!, 'shape', next) }],
  }))
  const applied = command.execute(draft.initial)
  expect(command.undo(applied)).toEqual(draft.initial)
  expect(command.execute(draft.initial)).toEqual(applied)
  const reopened = parseSceneJson(JSON.stringify(applied), true)
  expect(nativeSkinRecord(reopened.layers[0].model3d!.modeling!.objects[0])?.settings.source).toEqual(next)
})

it('retains Subdivision→Skin pose/weights/corrective recipe through native Undo/Redo, portable/draft/clone/Collapse, twoUV/materials and tangents', () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape'), object = data.modeling!.objects[0]
  data = { ...data, modeling: { ...data.modeling!, objects: [editPrimitiveUv(object, evaluatePolyObject(object).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object] } }
  data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_test', name: 'Surface' }).data
  data = edit(data, 'shape', { kind: 'add', type: 'subdivision', id: 'sub' }); data = edit(data, 'shape', { kind: 'add', type: 'skin', id: 'skin' }); object = data.modeling!.objects[0]
  expect(resolveNativeBone(nativeSkinRecord(object)!.settings.source as NativeSkinSource, 'removed_child').id).toBe('bone_root')
  const row = nativeSkinRecord(object)!, before = row.settings.source as NativeSkinSource, mesh = evaluatePolyObject(object, 1).mesh, weighted = autoNativeWeights(mesh, before), vertex = mesh.vertices[0].id
  const source: NativeSkinSource = { ...weighted, bones: weighted.bones.map(b => b.id !== 'bone_tip' ? b : { ...b, poseDelta: { ...b.poseDelta, rotation: { x: 0, y: 0, z: 20 } } }), morphs: [{ id: 'morph_test', name: 'Corrective', space: 'bind', weight: .5, deltas: { [vertex]: { x: .02, y: 0, z: 0 } } }] }
  const basis = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
  const command = makeModel3DStackCommand(basis, 'model', 'shape', { kind: 'update', id: row.id, settings: { source } })!, next = command.execute(basis), result = evaluatePolyObject(next.layers[0].model3d!.modeling!.objects[0])
  expect(nativeSkinInputMesh(object)).toEqual(mesh)
  expect(withNativeSkin(data, 'shape', source).modeling).toEqual(next.layers[0].model3d!.modeling)
  expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next); expect(result.uv.channels).toHaveLength(2); expect(Object.keys(result.faceSlots).length).toBeGreaterThan(0)
  const opened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(opened, opened.layers[0])
  expect(draft.model(draft.initial).modeling).toEqual(next.layers[0].model3d!.modeling)
  expect(evaluatePolyObject(cloneSingleLayer(opened.layers[0]).clonedLayer.model3d!.modeling!.objects[0])).toEqual(result)
  const collapsed = edit(next.layers[0].model3d!, 'shape', { kind: 'collapse' }); validateModel(collapsed); expect(evaluatePolyObject(collapsed.modeling!.objects[0])).toEqual(result)
  const geometry = primitiveRenderGeometry(result.mesh, result.uv, true); expect(Array.from(modelBakeFrames(geometry, 0).tangents).every(Number.isFinite)).toBe(true); geometry.dispose()
  expect(nativeGlbGeometryNotes(next.layers[0].model3d!)[0]).toContain('does not export a native skeleton')
  expect(nativeGlbGeometryNotes(collapsed)).toEqual([])
  const camera = new PerspectiveCamera(45, 1, .01, 100); camera.position.set(3, 2, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix()
  const projected = projectNativeSkeleton(source, new Matrix4(), camera, 500, 500)
  expect(projected.joints).toHaveLength(4); expect(projected.joints.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
  const tip = projected.joints.find(p => p.id === 'bone_tip:tail')!, posed = source.bones.find(b => b.id === 'bone_tip')!
  expect(posed.poseDelta.rotation.z).toBe(20); expect(Math.hypot(tip.x - projected.joints[1].x, tip.y - projected.joints[1].y)).toBeGreaterThan(1)
})
