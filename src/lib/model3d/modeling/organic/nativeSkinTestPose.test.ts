import { expect, it } from 'vitest'
import { addPrimitive, updatePrimitive } from '../poly/primitiveSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { newModelLayer } from '../../source/modelDefaults'
import { captureNativeBind, createNativeSkin } from './nativeSkinBinding'
import { nativeSkinInputMesh, withNativeSkin } from './nativeSkinCommands'
import { nativeSkinRecord } from './nativeRigState'
import { previewNativeSkinTestPose } from './nativeSkinTestPose'
import { paintNativeWeights } from './nativeWeightBrush'
import { defaultSubdivisionSettings } from '../stack/SubdivisionModifier'
import { triangulateMesh } from '../poly/meshTriangulation'
import '../../../registry/bootstrap'

it('renders a 90 degree test bend while paint updates only authoritative source weights', () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const objectId = 'shape'
  const base = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', objectId)
  const mesh = nativeSkinInputMesh(base.modeling!.objects[0])
  const skin = createNativeSkin(mesh)
  const source = withNativeSkin(base, objectId, skin)
  const test = { boneId: 'bone_root', axis: 'z' as const, angle: 90 }
  const posed = previewNativeSkinTestPose(source, objectId, test)
  const committed = nativeSkinRecord(source.modeling!.objects[0])!.settings.source
  const tested = nativeSkinRecord(posed.modeling!.objects[0])!.settings.source
  expect(committed.bones[0].poseDelta.rotation.z).toBe(0)
  expect(tested.bones[0].poseDelta.rotation.z).toBe(90)
  expect(tested.bind).toStrictEqual(committed.bind)
  expect(tested.weights).toStrictEqual(committed.weights)
  expect(evaluatePolyObject(posed.modeling!.objects[0]).mesh.vertices).not.toEqual(mesh.vertices)

  const vertex = mesh.vertices[0].id
  const painted = paintNativeWeights(committed, mesh, 'bone_tip', { mode: 'replace', radius: 20, falloff: 0, value: .3 }, new Map([[vertex, 1]]))
  const changed = withNativeSkin(source, objectId, painted)
  const testedAgain = nativeSkinRecord(previewNativeSkinTestPose(changed, objectId, test).modeling!.objects[0])!.settings.source
  const afterTest = nativeSkinRecord(changed.modeling!.objects[0])!.settings.source
  expect(testedAgain.bones[0].poseDelta.rotation.z).toBe(90)
  expect(afterTest.bones[0].poseDelta.rotation.z).toBe(0)
  expect(afterTest.weights[vertex]).toEqual([{ boneId: 'bone_tip', weight: .3 }, { boneId: 'bone_root', weight: .7 }])
  expect(testedAgain.weights).toEqual(afterTest.weights)
  expect(evaluatePolyObject(changed.modeling!.objects[0]).mesh.vertices).toEqual(mesh.vertices)
  expect(previewNativeSkinTestPose(changed, objectId, { ...test, angle: 0 })).toBe(changed)
  expect(previewNativeSkinTestPose(changed, objectId, { ...test, boneId: 'removed' })).toBe(changed)
})

it('validates a dense posed Skin past the raw pair limit without dropping topology or UVs', () => {
  const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const objectId = 'shape'
  const primitive = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'sphere', objectId)
  const base = updatePrimitive(primitive, objectId, object => ({ ...object, modifierStack: {
    version: 1, modifiers: [{ id: 'density', type: 'subdivision', version: 1, enabled: true, settings: { ...defaultSubdivisionSettings } }],
  } }))
  const mesh = nativeSkinInputMesh(base.modeling!.objects[0])
  expect(triangulateMesh(mesh)).toHaveLength(2976)
  const skin = createNativeSkin(mesh)
  const bound = captureNativeBind(mesh, { ...skin, bones: skin.bones.map(bone => bone.parentId ? bone : {
    ...bone, restLocal: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
  }) })
  const source = withNativeSkin(base, objectId, bound)
  const rest = evaluatePolyObject(source.modeling!.objects[0])
  const posed = previewNativeSkinTestPose(source, objectId, { boneId: 'bone_root', axis: 'z', angle: 90 })
  const object = posed.modeling!.objects[0]
  const output = evaluatePolyObject(object)
  expect(evaluatePolyObject(object)).toBe(output)
  expect(output.mesh.edges).toEqual(rest.mesh.edges)
  expect(output.uv).toEqual(rest.uv)
  const before = rest.mesh.vertices[0].position
  const after = output.mesh.vertices[0].position
  expect(after.x).toBeCloseTo(-before.y, 10)
  expect(after.y).toBeCloseTo(before.x, 10)
  expect(after.z).toBeCloseTo(before.z, 10)
  expect(nativeSkinRecord(source.modeling!.objects[0])?.settings.source.bones[0].poseDelta.rotation.z).toBe(0)
})
