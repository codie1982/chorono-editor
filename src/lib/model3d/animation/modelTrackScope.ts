import { lookAtWeightPath } from '../links/lookAtWeight'
import { MODEL_POSE_DRIVER_CONTROLS, modelFaceAddress, modelJointRotationPath, modelPoseDriverControlPath } from './modelCharacterPath'
import type { ModelSelection } from '../inspection/types'
import type { Model3DData } from '../types'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { SCENE_OBJECT_SELECTION_INSTANCE } from '../source/modelSceneObjects'
import { MODEL_INSTANCE_NODE_ID } from '../inspection/modelSelection'

/** Strip the private owner prefix while retaining the stable 3D property path.
 * Outer 2D tracks never enter a model clip, but this rejects them if passed by
 * an adapter. The result is deterministic across saves and object renames. */
export function modelPathFromTrack(target: string): string | null {
  const match = target.match(/^layers\.[^.]+\.(model3d\..+)$/)
  return match?.[1] ?? null
}

/** Only the selected object's own properties belong to its animation view.
 * Imported node transforms are node owned; shared instance materials and
 * cameras remain separate channels rather than appearing on every node. */
export function modelTrackBelongsToSelection(target: string, selection?: ModelSelection): boolean {
  const path = modelPathFromTrack(target)
  if (!path) return false
  if (!selection) return true
  if (path === lookAtWeightPath(selection) || path === modelJointRotationPath(selection.instanceId, selection.nodeId)
    || modelFaceAddress(path)?.instanceId === selection.instanceId
    || path.startsWith(`model3d.content.instances.${selection.instanceId}.rig.ik.`)
    || MODEL_POSE_DRIVER_CONTROLS.some(control => path === modelPoseDriverControlPath(selection.instanceId, control))) return true
  if (selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE)
    return path.startsWith(`model3d.sceneObjects.objectsById.${selection.nodeId}.`)
  if (selection.nodeId === MODEL_INSTANCE_NODE_ID)
    return path.startsWith(`model3d.content.instances.${selection.instanceId}.`)
  return path.startsWith(selection.instanceId === PRIMITIVE_SELECTION_INSTANCE
    ? `model3d.modeling.objectsById.${selection.nodeId}.`
    : `model3d.content.instances.${selection.instanceId}.nodes.${selection.nodeId}.`)
}

/** Human name for the active object header; identity still comes from IDs. */
export function modelSelectionName(data: Model3DData | undefined, selection?: ModelSelection): string | null {
  if (!selection) return null
  if (selection.instanceId === PRIMITIVE_SELECTION_INSTANCE)
    return data?.modeling?.objects.find(item => item.id === selection.nodeId)?.name ?? null
  if (selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE)
    return data?.sceneObjects?.objects.find(item => item.id === selection.nodeId)?.name ?? null
  const instance = data?.content?.instances[selection.instanceId]
  if (selection.nodeId === MODEL_INSTANCE_NODE_ID) return instance?.name ?? null
  const node = instance?.nodes[selection.nodeId]
  return node ? `${instance.name} / ${node.name ?? selection.nodeId}` : null
}
