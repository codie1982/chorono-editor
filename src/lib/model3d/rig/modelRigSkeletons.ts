import type { Model3DData } from '../types'
import { modelPlacementMatrix } from '../modeling/object-tools/modelPlacementMatrix'
import type { PrimitiveObject } from '../modeling/poly/primitiveSource'
import { autoNativeWeights, rebindNativeSkin } from '../modeling/organic/nativeSkinBinding'
import { nativeSkinInputMesh, withNativeSkin } from '../modeling/organic/nativeSkinCommands'
import { nativeBoneMatrices, type NativeBone } from '../modeling/organic/nativeSkinSource'
import { rigidBoneTransform } from './nativeSkeletonAuthoring'
import { assertModelRigSkeletons, type ModelRigSkeleton } from './modelRigSkeletonSource'

export type { ModelRigSkeleton } from './modelRigSkeletonSource'
export type ModelRigBindWeights = 'distance' | 'bone' | 'empty'

/** Add or replace one standalone skeleton without changing its position in
 * the list. This source-only operation is committed by the caller's command. */
export function withModelRigSkeleton(data: Model3DData, skeleton: ModelRigSkeleton): Model3DData {
  const previous = data.rigSkeletons?.skeletons ?? []
  const skeletons = previous.some(item => item.id === skeleton.id)
    ? previous.map(item => item.id === skeleton.id ? skeleton : item)
    : [...previous, skeleton]
  const rigSkeletons = { version: 1 as const, skeletons }
  assertModelRigSkeletons(rigSkeletons)
  return { ...data, rigSkeletons }
}

/** Delete one unbound skeleton. Legacy scenes and missing IDs are no-ops. */
export function removeModelRigSkeleton(data: Model3DData, id: string): Model3DData {
  if (!data.rigSkeletons?.skeletons.some(item => item.id === id)) return data
  const skeletons = data.rigSkeletons.skeletons.filter(item => item.id !== id)
  if (skeletons.length) return { ...data, rigSkeletons: { version: 1, skeletons } }
  const { rigSkeletons: _rigSkeletons, ...withoutSkeletons } = data
  return withoutSkeletons
}

/** Explain bind admission without evaluating topology during pointer hover. */
export function modelRigBindReason(object: PrimitiveObject | undefined): string | undefined {
  if (!object || object.referenceOf) return 'Choose an independent native mesh.'
  if (object.frozen || object.visible === false) return 'Show and unfreeze the mesh before binding.'
  if (object.modifierStack?.modifiers.some(modifier => modifier.type === 'skin')) return 'This mesh already owns a Skin.'
}

/** Capture an existing Skin on one native mesh, transferring ownership from
 * the standalone scene skeleton atomically. Only positive uniform placement
 * is supported, as for all native primitives. The source mesh stays in its
 * existing position, and the bones retain their identities and scene-space
 * endpoints. Errors preserve the standalone skeleton and every object. */
export function bindModelRigSkeleton(
  data: Model3DData, rigId: string, objectId: string, mode: ModelRigBindWeights, boneId?: string,
): Model3DData {
  const skeleton = data.rigSkeletons?.skeletons.find(item => item.id === rigId)
  if (!skeleton) throw new Error('Choose an unbound skeleton.')
  const object = data.modeling?.objects.find(candidate => candidate.id === objectId)
  const reason = modelRigBindReason(object)
  if (!object || reason) throw new Error(reason ?? 'Choose an independent native mesh.')
  if (mode !== 'distance' && mode !== 'bone' && mode !== 'empty') throw new Error('Choose a Skin weight initialization.')
  const bones = skeletonInMesh(skeleton.bones, object)
  const active = bones.find(bone => bone.id === boneId && bone.deform)
  if (mode === 'bone' && !active) throw new Error('Choose a deform bone to receive the initial weights.')
  const mesh = nativeSkinInputMesh(object)
  const weights = mode === 'bone' && active
    ? Object.fromEntries(mesh.vertices.map(vertex => [vertex.id, [{ boneId: active.id, weight: 1 }]]))
    : {}
  let source = rebindNativeSkin(mesh, { version: 1, bones, bind: { inputFingerprint: '', restFingerprint: '', inverseBind: {} }, weights, morphs: [] })
  if (mode === 'distance') source = autoNativeWeights(mesh, source)
  const bound = withNativeSkin(data, objectId, source)
  return removeModelRigSkeleton(bound, rigId)
}

/** Convert scene-placement joints to mesh-local rigid frames. Translation
 * and length are divided by the mesh scale, while the root frame loses
 * mesh rotation. Descendant local rotations already share the same axes.
 * This makes J_bind · inverseBind identity in mesh space. */
function skeletonInMesh(bones: readonly NativeBone[], object: PrimitiveObject): NativeBone[] {
  const sceneToMesh = modelPlacementMatrix(object).invert()
  const rest = nativeBoneMatrices(bones, false)
  const units = 1 / object.scale
  const scalePosition = ({ x, y, z }: NativeBone['restLocal']['position']) => ({ x: x * units, y: y * units, z: z * units })
  return bones.map(bone => ({
    ...bone,
    restLocal: bone.parentId === null
      ? rigidBoneTransform(sceneToMesh.clone().multiply(rest.get(bone.id)!))
      : { ...bone.restLocal, position: scalePosition(bone.restLocal.position) },
    poseDelta: { ...bone.poseDelta, position: scalePosition(bone.poseDelta.position) },
    displayLength: bone.displayLength * units,
  }))
}
