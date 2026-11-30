import type { ChronoScene, AnimatableValue } from '../../types'
import { applyModelCharacterPose, type ModelCharacterPose } from '../../model3d/animation/modelCharacterPose'
import { boundModelFaceChannels, modelFaceValuePath, modelJointRotationPath } from '../../model3d/animation/modelCharacterPath'
import { IDENTITY_QUATERNION } from '../../geometry/UnitQuaternion'
import { contentTimelineContext } from '../../timeline/authoring/TimelineAuthoringContext'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import type { ModelContentInstance } from '../../model3d/content/types'

/** Immutable scoped edit for a prepared imported instance. The owning model
 * draft validates both decoded IDs and clip writer ownership before publish. */
export function editModelPoseInstance(scene: ChronoScene, instanceId: string,
  edit: (instance: ModelContentInstance) => ModelContentInstance): ChronoScene {
  const layer = scene.layers[0], model = layer?.model3d, content = model?.content
  const instance = content?.instances[instanceId]
  if (!model || !content || !instance || instance.frozen) throw new Error('Select an editable imported model.')
  const next = edit(instance)
  return { ...scene, layers: [{ ...layer, model3d: { ...model, content: { ...content,
    instances: { ...content.instances, [instanceId]: next } } } }] }
}

/** Apply a static pose or insert all of its atomic control keys at one local
 * playhead in one draft command. Newly animated bones register an identity
 * base; a sampled quaternion or facial expression is never copied to base. */
export function applyModelPoseAtTime(scene: ChronoScene, instanceId: string, pose: ModelCharacterPose,
  timelineId?: string, timeMs = 0): ChronoScene {
  const prepared = editModelPoseInstance(scene, instanceId, instance => {
    const next = applyModelCharacterPose(instance, pose)
    if (!timelineId || !Object.keys(pose.joints).length) return timelineId ? instance : next
    const jointRotations = { ...instance.jointRotations }
    for (const id of Object.keys(pose.joints)) jointRotations[id] ??= IDENTITY_QUATERNION
    return { ...instance, jointRotations }
  })
  if (!timelineId) return prepared
  const layer = prepared.layers[0], instance = layer.model3d!.content!.instances[instanceId]
  const authoredValues = new Map<string, AnimatableValue>()
  const set = (path: string, value: AnimatableValue) => authoredValues.set(`layers.${layer.id}.${path}`, value)
  for (const [id, value] of Object.entries(pose.joints)) set(modelJointRotationPath(instanceId, id), value)
  for (const role of boundModelFaceChannels(instance.face)) {
    const value = pose.face[role]
    if (value !== undefined) set(modelFaceValuePath(instanceId, role), value)
  }
  const plan = prepareSetKey(prepared, { timelineId, layerIds: [layer.id], keyset: 'selected', timeMs,
    selectedTargets: new Set(authoredValues.keys()), authoredValues, context: contentTimelineContext(prepared, layer.id, timelineId) })
  if (!plan.command || plan.targets.length !== authoredValues.size)
    throw new Error(plan.diagnostics[0]?.reason ?? 'No bindable pose controls at the playhead.')
  return plan.command.execute(prepared)
}

/** Release one unkeyed offset for rebinding to a native clip, IK or face.
 * Empty Dope Sheet tracks for this offset are removed in the same commit. */
export function clearModelJointOffset(scene: ChronoScene, instanceId: string, boneId: string): ChronoScene {
  const target = `layers.${scene.layers[0].id}.${modelJointRotationPath(instanceId, boneId)}`
  if (scene.timelines.some(clip => clip.tracks.some(track => track.target === target && track.keyframes.length)))
    throw new Error('Delete this joint’s pose keys from its clips before clearing the local offset.')
  const cleared = editModelPoseInstance(scene, instanceId, instance => {
    const jointRotations = { ...instance.jointRotations }
    delete jointRotations[boneId]
    return { ...instance, jointRotations: Object.keys(jointRotations).length ? jointRotations : undefined }
  })
  return { ...cleared, timelines: cleared.timelines.map(clip => ({ ...clip, tracks: clip.tracks.filter(track => track.target !== target) })) }
}
