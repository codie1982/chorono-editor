import { isHelperId, isInputId, helperIds, inputIds, type FaceKey } from '../face/helpers/source'
import type { Layer } from '../../types'
import type { ModelContentInstance } from '../content/types'
import { FACE_CHANNELS, type ModelFaceSettings } from '../face/modelFaceSource'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'
import { writePropertyPath } from '../../scene/properties/writePropertyPath'

/** The private quaternion target addresses one imported bone's local offset. */
export const modelJointRotationPath = (instanceId: string, boneId: string) =>
  `model3d.content.instances.${instanceId}.jointRotations.${boneId}` as const

/** The two authored controls are scalar inputs. Solved measurements and
 * taught rotations are evaluated later on the pose, outside clip and Wire targets. */
export const MODEL_POSE_DRIVER_CONTROLS = ['hold', 'holdPosition'] as const
export type ModelPoseDriverControl = typeof MODEL_POSE_DRIVER_CONTROLS[number]
export const modelPoseDriverControlPath = (instanceId: string, control: ModelPoseDriverControl) =>
  `model3d.content.instances.${instanceId}.poseDriver.${control}` as const
export const isModelPoseDriverControlPath = (path: string): boolean =>
  /^model3d\.content\.instances\.[^.]+\.poseDriver\.(hold|holdPosition)$/.test(path)

/** Stable role path. The .L/.R suffix is part of the serialized value key. */
export const modelFaceValuePath = (instanceId: string, channel: FaceKey) =>
  `model3d.content.instances.${instanceId}.face.values.${channel}` as const

/** Recognize a supported face role without relaxing the general path parser. */
export function modelFaceAddress(path: string): { instanceId: string; channel: FaceKey; root: string } | undefined {
  const match = /^(model3d\.content\.instances\.([^.]+)\.face\.values)\.(.+)$/.exec(path)
  if (!match) return
  const channel = isHelperId(match[3]) || isInputId(match[3]) ? match[3] : FACE_CHANNELS.find(name => name === match[3])
  if (channel) return { instanceId: match[2], channel, root: match[1] }
}

/** Adapt exact A4 source keys with .L/.R suffixes for render materialization. */
export function modelRenderPropertyParts(path: string): string[] {
  const face = modelFaceAddress(path)
  return face ? [...face.root.split('.'), face.channel] : path.split('.')
}

/** Return roles that currently have valid binding slots, in UI display order. */
export function boundModelFaceChannels(face?: ModelFaceSettings): readonly FaceKey[] {
  if (!face) return []
  return [...inputIds(face), ...helperIds(face), ...FACE_CHANNELS.filter(channel => {
    if (channel === 'eyeFocus') return !!face.eyes?.focus
    if (channel === 'jawOpen') return !!face.jaw
    if (channel === 'eyeLookX' || channel === 'eyeLookY') return !!(face.eyes?.leftId || face.eyes?.rightId)
    return !!face.morphs[channel]
  })]
}

/** Exact registered character leaves for the already-bound imported instance. */
export function modelCharacterPaths(instanceId: string, instance: ModelContentInstance): string[] {
  const ikRoot = `model3d.content.instances.${instanceId}.rig.ik`
  return [...Object.keys(instance.jointRotations ?? {}).map(id => modelJointRotationPath(instanceId, id)),
    ...boundModelFaceChannels(instance.face).map(channel => modelFaceValuePath(instanceId, channel)),
    ...(instance.poseDriver ? MODEL_POSE_DRIVER_CONTROLS.map(control => modelPoseDriverControlPath(instanceId, control)) : []),
    ...(instance.rig?.ik ? [`${ikRoot}.influence`,
      ...['targetOffset', 'poleOffset'].flatMap(field => ['x', 'y', 'z'].map(axis => `${ikRoot}.${field}.${axis}`))] : [])]
}

/** Read a literal A4 value key or a regular model channel; never creates data. */
export function readModelCharacterValue(layer: Layer, path: string): unknown {
  const face = modelFaceAddress(path)
  return face ? layer.model3d?.content?.instances[face.instanceId]?.face?.values[face.channel] : readPropertyPath(layer, path)
}

/** Copy a face values record without restructuring existing portable files. */
export function writeModelCharacterValue(layer: Layer, path: string, value: unknown): Layer {
  const face = modelFaceAddress(path)
  if (!face) return writePropertyPath(layer, path, value)
  const values = layer.model3d?.content?.instances[face.instanceId]?.face?.values
  if (!values || !Object.hasOwn(values,face.channel) || values[face.channel] === value) return layer
  return writePropertyPath(layer, face.root, { ...values, [face.channel]: value })
}
