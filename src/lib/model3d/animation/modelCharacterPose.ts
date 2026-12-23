import { isHelperId, isInputId, type FaceKey } from '../face/helpers/source'
import type { ModelContentInstance, ModelInventory } from '../content/types'
import type { ModelRigPreview } from '../rig/modelRigPreview'
import { FACE_CHANNELS, faceChannelRange, modelFaceJointIds } from '../face/modelFaceSource'
import { IDENTITY_QUATERNION, isUnitQuaternion, multiplyUnitRotations, xyzDegreeRotation, type UnitQuaternion } from '../../geometry/UnitQuaternion'
import { boundModelFaceChannels, modelFaceValuePath } from './modelCharacterPath'

export const MAX_CHARACTER_POSES = 32

/** Pose controls in one imported instance's revision. Bone offsets compose
 * after legacy local XYZ/TRS. Face values use their existing normalized roles. */
export interface ModelCharacterPose {
  readonly joints: Readonly<Record<string, UnitQuaternion>>
  readonly face: Readonly<Partial<Record<FaceKey, number>>>
}

export interface SavedModelCharacterPose extends ModelCharacterPose {
  readonly id: string
  readonly name: string
  readonly revision: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** A live solver or native clip owns a whole joint rotation. Legacy authored
 * Euler keys are the local base, upon which the single offset is composed. */
export function canOffsetModelJoint(instance: ModelContentInstance, id: string): boolean {
  return Object.hasOwn(instance.nodes, id)
    && !instance.native?.channels.some(channel => channel.nodeId === id && channel.field === 'rotation')
    && instance.rig?.ik.rootId !== id && instance.rig?.ik.middleId !== id
    && !modelFaceJointIds(instance.face).includes(id)
}

/** Check portable settings before decode. A stored pose can remain in the
 * library through binding edits; applying it rechecks current ownership. */
export function assertModelCharacterSource(instance: ModelContentInstance): void {
  if (instance.jointRotations !== undefined) {
    assertJointMap(instance, instance.jointRotations)
    if (Object.keys(instance.jointRotations).some(id => !canOffsetModelJoint(instance, id)))
      throw new Error('A local joint offset conflicts with saved IK, face or native clip ownership.')
  }
  const library = instance.poseLibrary
  if (library === undefined) return
  if (!Array.isArray(library) || library.length > MAX_CHARACTER_POSES) throw new Error('Invalid 3D pose library.')
  const ids = new Set<string>()
  for (const pose of library) {
    if (!isRecord(pose) || Object.keys(pose).length !== 5 || typeof pose.id !== 'string' || !/^pose_[a-f0-9-]{36}$/.test(pose.id)
      || ids.has(pose.id) || typeof pose.name !== 'string' || !pose.name.trim() || pose.name.length > 60
      || pose.revision !== instance.revision || !isRecord(pose.face)) throw new Error('Invalid or stale named 3D pose.')
    ids.add(pose.id)
    assertJointMap(instance, pose.joints)
    if (!Object.keys(pose.joints).length && !Object.keys(pose.face).length) throw new Error('A named pose must contain a joint or face control.')
    for (const [channel, value] of Object.entries(pose.face)) {
      const role = isHelperId(channel) || isInputId(channel) ? channel : FACE_CHANNELS.find(id => id === channel)
      if (!role) throw new Error('Unknown face pose control.')
      const [min, max] = faceChannelRange(role)
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
        throw new Error('Face pose value is outside its normalized range.')
    }
  }
}

/** Require actual decoded bones of the exact model revision. */
export function assertModelCharacterInventory(instance: ModelContentInstance, inventory: ModelInventory): void {
  if (!instance.jointRotations && !instance.poseLibrary) return
  const joints = new Set(inventory.nodes.filter(node => node.kind === 'Bone').map(node => node.id))
  if (instance.revision !== inventory.revision || [instance.jointRotations, ...(instance.poseLibrary ?? []).map(pose => pose.joints)]
    .some(offsets => Object.keys(offsets ?? {}).some(id => !joints.has(id))))
    throw new Error('A character pose references a missing imported bone.')
}

/** Capture the evaluated controls and local FK test offsets. Temporary face
 * remapping must first be saved so a role retains its existing target. */
export function captureModelCharacterPose(instance: ModelContentInstance, preview?: ModelRigPreview, selectedJoint?: string): ModelCharacterPose {
  const joints = { ...instance.jointRotations }
  if (selectedJoint && canOffsetModelJoint(instance, selectedJoint)) joints[selectedJoint] ??= IDENTITY_QUATERNION
  for (const [id, rotation] of Object.entries(preview?.rotations ?? {})) {
    if (canOffsetModelJoint(instance, id)) joints[id] = multiplyUnitRotations(joints[id] ?? IDENTITY_QUATERNION, xyzDegreeRotation(rotation))
  }
  const face = instance.face
  const test = preview?.face
  if (test && (!face || JSON.stringify([face.jaw, face.eyes, face.morphs, face.helpers, face.inputs]) !== JSON.stringify([test.jaw, test.eyes, test.morphs, test.helpers, test.inputs])))
    throw new Error('Save the face bindings before capturing this pose.')
  const values: Partial<Record<FaceKey, number>> = {}
  for (const channel of boundModelFaceChannels(face)) values[channel] = (test ?? face)!.values[channel]
  return { joints, face: values }
}

/** Select a nonempty set of bound, writable face controls and blend them
 * against the evaluated pose. A mask always excludes body rotations. Reject
 * the entire edit on missing controls, duplicates or Wire-owned targets.
 * The returned sparse pose leaves every unselected channel untouched. */
export function maskedFacePose(instance: ModelContentInstance, pose: ModelCharacterPose,
  mask: readonly FaceKey[], weight: number, driven: ReadonlySet<string>, instanceId: string): ModelCharacterPose {
  if (!Number.isFinite(weight) || weight < 0 || weight > 1 || !mask.length || new Set(mask).size !== mask.length)
    throw Error('Choose distinct face controls and a weight between 0 and 1.')
  const bound = new Set(boundModelFaceChannels(instance.face))
  const face: Partial<Record<FaceKey, number>> = {}
  for (const role of mask) {
    const target = pose.face[role]
    const base = instance.face?.values[role]
    if (!bound.has(role) || target === undefined || base === undefined)
      throw Error('Bind every selected face role and include it in the pose.')
    if (driven.has(modelFaceValuePath(instanceId, role))) throw Error('Choose the Wire source instead of its driven face target.')
    const [min,max] = faceChannelRange(role)
    if (!Number.isFinite(target) || target < min || target > max) throw Error('Invalid face pose value.')
    face[role] = weight === 1 ? target : base + weight * (target - base)
  }
  return { face, joints: {} }
}

/** Merge one pose onto the current live binding. Existing controls outside
 * the pose are preserved. Invalid ownership refuses the entire operation. */
export function applyModelCharacterPose(instance: ModelContentInstance, pose: ModelCharacterPose): ModelContentInstance {
  if (instance.frozen) throw new Error('Unfreeze the model to edit its pose.')
  const roles = boundModelFaceChannels(instance.face)
  if (Object.keys(pose.face).some(channel => !roles.some(role => role === channel)))
    throw new Error('Restore the mapped face controls to use this pose.')
  const next = { ...instance }
  if (Object.keys(pose.joints).length) next.jointRotations = { ...instance.jointRotations, ...pose.joints }
  if (instance.face && Object.keys(pose.face).length) {
    const values = {...instance.face.values}
    for (const key of roles) {
      const value = pose.face[key]
      if (value !== undefined) values[key] = value
    }
    next.face = {...instance.face, values}
  }
  assertModelCharacterSource(next)
  return next
}

/** A quaternion map addresses local imported IDs and owns exact finite values. */
function assertJointMap(instance: ModelContentInstance, joints: unknown): asserts joints is ModelCharacterPose['joints'] {
  if (!isRecord(joints) || Object.entries(joints).some(([id, value]) =>
    !/^n[0-9]+$/.test(id) || !Object.hasOwn(instance.nodes, id) || !isUnitQuaternion(value)))
    throw new Error('Invalid local joint quaternion or bone ID.')
}
