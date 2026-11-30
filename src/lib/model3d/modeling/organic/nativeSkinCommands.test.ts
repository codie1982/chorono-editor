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
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { autoNativeWeights } from './nativeSkinBinding'
import { nativeSkinInputMesh, withNativeSkin } from './nativeSkinCommands'
import { nativeSkinRecord, resolveNativeBone } from './nativeRigState'
import type { NativeSkinSource } from './nativeSkinSource'
import { nativeGlbGeometryNotes } from '../../render/modelGlbReport'
import { projectNativeSkeleton } from '../../inspection/projectNativeSkeleton'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import '../../../registry/bootstrap'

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
