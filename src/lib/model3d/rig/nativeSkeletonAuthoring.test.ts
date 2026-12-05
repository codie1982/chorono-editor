import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { cloneLayerForDuplicate, emptyScene } from '../../defaults'
import { ModelClipDraft } from '../../editor/detail/ModelClipDraft'
import { RuntimeSceneCompiler } from '../../export/runtime/RuntimeSceneCompiler'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { addPrimitive, updatePrimitive } from '../modeling/poly/primitiveSource'
import { evaluatePolyObject } from '../modeling/poly/evaluatePolyObject'
import { modelPlacementMatrix } from '../modeling/object-tools/modelPlacementMatrix'
import { nativeSkinRecord } from '../modeling/organic/nativeRigState'
import { nativeGlbGeometryNotes } from '../render/modelGlbReport'
import { newModelLayer, validateModel } from '../source/modelDefaults'
import { bindModelRigSkeleton, withModelRigSkeleton } from './modelRigSkeletons'
import { extendNativeSkeleton, moveNativeSkeletonJoint, nativeBoneBranch, nativeBonePoseTranslation, nativeSkeletonSegments } from './nativeSkeletonAuthoring'
import '../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const p = (x: number, y: number, z: number) => ({ x, y, z })
const points = [p(0, 0, 0), p(0, 1, 0), p(0, 2, 0), p(0, 3, 0)]
const makeBones = () => extendNativeSkeleton([], points)
const expectPoint = (actual: ReturnType<typeof p>, expected: ReturnType<typeof p>) => {
  expect(new Vector3(actual.x, actual.y, actual.z).distanceTo(new Vector3(expected.x, expected.y, expected.z))).toBeLessThan(1e-9)
}

describe('native rest skeleton authoring', () => {
  it('makes three bones, appends a branch from the named tail and keeps unrelated bone identity', () => {
    const bones = makeBones()
    const branch = extendNativeSkeleton(bones, [p(1, 1, 0)], 'bone_1')
    expect(branch.slice(0, -1)).toEqual(bones)
    expect(branch[0]).toBe(bones[0])
    expect(branch[3]).toMatchObject({ id: 'bone_4', parentId: 'bone_1', displayLength: 1 })
    const endpoints = nativeSkeletonSegments(branch).find(segment => segment.boneId === 'bone_4')!
    expect(endpoints.connectedToParent).toBe(true)
    expectPoint(endpoints.head, p(0, 1, 0))
    expectPoint(endpoints.tail, p(1, 1, 0))
    expect(() => extendNativeSkeleton(bones, [p(0, 1, 0)], 'bone_1')).toThrow('distinct')
    expect(() => extendNativeSkeleton(bones, [p(1, 1, 0)], 'missing')).toThrow('parent')
  })

  it('moves a shared joint while neighboring endpoints stay in place, with a separate branch move', () => {
    const branch = extendNativeSkeleton(makeBones(), [p(1, 1, 0)], 'bone_1')
    const joint = p(0, 1, .5)
    const edited = moveNativeSkeletonJoint(branch, 'bone_2', 'head', joint)
    const look = (bones: typeof branch, id: string) => nativeSkeletonSegments(bones).find(segment => segment.boneId === id)!
    expectPoint(look(edited, 'bone_1').tail, joint)
    expectPoint(look(edited, 'bone_2').head, joint)
    expectPoint(look(edited, 'bone_2').tail, p(0, 2, 0))
    expectPoint(look(edited, 'bone_4').head, joint)
    expectPoint(look(edited, 'bone_4').tail, p(1, 1, 0))
    const movedBranch = moveNativeSkeletonJoint(branch, 'bone_2', 'head', joint, true)
    expectPoint(look(movedBranch, 'bone_3').tail, p(0, 3, .5))
    expectPoint(look(movedBranch, 'bone_4').tail, p(1, 1, 0))
    expect(() => moveNativeSkeletonJoint(branch, 'bone_1', 'tail', p(0, 0, 0))).toThrow('distinct')
  })

  it('converts a translated posed head through the rotated parent and rest frames', () => {
    const [root, child] = extendNativeSkeleton([], [p(0, 0, 0), p(0, 1, 0), p(0, 1, 1)])
    const bones = [
      { ...root, poseDelta: { position: p(2, 0, 0), rotation: p(0, 0, 90) } },
      { ...child, poseDelta: { position: p(0, 1, 0), rotation: p(10, 20, 30) } },
    ]
    const target = p(1, -2, 1)
    const convert = nativeBonePoseTranslation(bones, child.id)!
    // The parent turns local +X into +Y. The child's rest swing turns
    // its +Y into parent +Z and its +Z into parent −Y.
    expectPoint(convert(target), p(-2, 1, 0))
    const moved = [bones[0], { ...bones[1], poseDelta: { ...bones[1].poseDelta, position: convert(target) } }]
    expectPoint(nativeSkeletonSegments(moved, true)[1].head, target)
    expect(nativeSkeletonSegments(moved)).toEqual(nativeSkeletonSegments(bones))
    expect(nativeBonePoseTranslation(bones, 'missing')).toBeUndefined()
  })

  it('collects every descendant, even in reverse storage order', () => {
    const branch = extendNativeSkeleton(makeBones(), [p(1, 1, 0)], 'bone_1').reverse()
    expect(Array.from(nativeBoneBranch(branch, 'bone_2'))).toEqual(['bone_2', 'bone_3'])
    expect(Array.from(nativeBoneBranch(branch, 'missing'))).toEqual([])
  })
})

describe('portable unbound native rigs', () => {
  const model = newModelLayer('model', 'asset')
  const dataWithMesh = () => addPrimitive(model.model3d!, inventory, 'box', 'body')

  it('round-trips the unbound skeleton and binds without moving rest mesh or bone endpoints', () => {
    const bones = makeBones()
    const placed = updatePrimitive(dataWithMesh(), 'body', current => ({
      ...current, position: p(4, -1, 2), rotation: p(20, 45, 15), scale: 2,
    }))
    const source = withModelRigSkeleton(placed, { id: 'leg', name: 'Leg', bones })
    const scene = { ...emptyScene(), layers: [{ ...model, model3d: source }],
      assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
    const reopenedScene = parseSceneJson(JSON.stringify(scene), true)
    const reopened = reopenedScene.layers[0].model3d!
    expect(reopened.rigSkeletons).toEqual(source.rigSkeletons)
    const copied = cloneLayerForDuplicate(reopenedScene.layers[0]).model3d!
    expect(copied.rigSkeletons).toEqual(reopened.rigSkeletons)
    expect(copied.rigSkeletons).not.toBe(reopened.rigSkeletons)
    expect(new RuntimeSceneCompiler().compile(reopenedScene).layers[0].model3d!.rigSkeletons).toBeUndefined()
    expect(nativeGlbGeometryNotes(reopened)).toEqual(['Leg: Unbound skeletons stay in the Chorono project.'])
    const bound = bindModelRigSkeleton(reopened, 'leg', 'body', 'distance')
    validateModel(bound)
    expect(bound.rigSkeletons).toBeUndefined()
    expect(reopened.rigSkeletons?.skeletons[0].id).toBe('leg')
    const draft = new ModelClipDraft(reopenedScene, reopenedScene.layers[0])
    const published = draft.model({ ...draft.initial, layers: [{ ...draft.initial.layers[0], model3d: bound }] })
    expect(published.rigSkeletons).toBeUndefined()
    const object = bound.modeling!.objects[0]
    const skin = nativeSkinRecord(object)!.settings.source
    expect(skin.bones.map(bone => bone.id)).toEqual(bones.map(bone => bone.id))
    expect(evaluatePolyObject(object).mesh).toEqual(evaluatePolyObject(placed.modeling!.objects[0]).mesh)
    const meshToScene = modelPlacementMatrix(object)
    const reference = nativeSkeletonSegments(bones)
    nativeSkeletonSegments(skin.bones).forEach((actual, index) => {
      for (const endpoint of ['head', 'tail'] as const) {
        const { x, y, z } = actual[endpoint]
        expectPoint(new Vector3(x, y, z).applyMatrix4(meshToScene), reference[index][endpoint])
      }
    })
  })

  it('supports empty and rigid weight seeds, keeps other rigs, and rejects binding over a Skin', () => {
    const bones = makeBones()
    const withLeg = withModelRigSkeleton(dataWithMesh(), { id: 'leg', name: 'Leg', bones })
    const source = withModelRigSkeleton(withLeg, { id: 'other', name: 'Other', bones })
    const empty = bindModelRigSkeleton(source, 'leg', 'body', 'empty')
    expect(nativeSkinRecord(empty.modeling!.objects[0])!.settings.source.weights).toEqual({})
    expect(empty.rigSkeletons?.skeletons.map(item => item.id)).toEqual(['other'])
    expect(() => bindModelRigSkeleton(empty, 'other', 'body', 'empty')).toThrow('already owns a Skin')
    const rigid = bindModelRigSkeleton(source, 'leg', 'body', 'bone', 'bone_2')
    const weights = nativeSkinRecord(rigid.modeling!.objects[0])!.settings.source.weights
    expect(Object.values(weights).every(value => value[0].boneId === 'bone_2' && value[0].weight === 1)).toBe(true)
    expect(() => bindModelRigSkeleton(source, 'leg', 'body', 'bone', 'missing')).toThrow('deform bone')
    expect(source.rigSkeletons?.skeletons).toHaveLength(2)
  })
})
