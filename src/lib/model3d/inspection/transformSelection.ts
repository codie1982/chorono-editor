import { SHAPE_SELECTION_INSTANCE, updateNativeShape } from '../modeling/creation/nativeShapeSource'
import type { Model3DData } from '../types'
import type { ModelSelection } from './types'
import { PRIMITIVE_SELECTION_INSTANCE, updatePrimitive } from '../modeling/poly/primitiveSource'
import { SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject, type ModelSceneObject, type ScenePoint } from '../source/modelSceneObjects'
import { dragCameraPosition, dragCameraTarget, rotateSceneCamera } from '../source/modelCameraAim'
import { dragLightPosition, dragLightTarget, effectiveSceneLightTarget, rotateSceneLight } from '../source/modelLightAim'

export type ModelTransformTool = 'move' | 'rotate' | 'scale'
export type ModelAxis = 'x' | 'y' | 'z'
export type ModelScenePivot = 'position' | 'target'

/** Read the handle in scene-world metres. Old point lights with a coincident
 * target retain their source while the editor supplies a usable aim guide. */
export function modelScenePivot(object: ModelSceneObject, pivot: ModelScenePivot): ScenePoint {
  return pivot === 'target' && object.kind === 'light' ? effectiveSceneLightTarget(object) : object[pivot]
}

/** Write one absolute scene-world point using the camera or light's aim
 * invariant. The caller owns validation, history and selection state. */
export function moveModelScenePivot(object: ModelSceneObject, pivot: ModelScenePivot, point: ScenePoint): ModelSceneObject {
  if (object.kind === 'camera') return pivot === 'position' ? dragCameraPosition(object, point) : dragCameraTarget(object, point)
  return pivot === 'position' ? dragLightPosition(object, point) : dragLightTarget(object, point)
}

/** Apply one 3D gizmo sample to detached source. Move deltas are local model
 * units, rotate deltas are degrees and scale deltas are positive factors.
 * Primitive scale is uniform in v4; imported nodes have XYZ scale. No input is
 * mutated, and missing selections fail before the draft command is prepared. */
export function transformSelection(data: Model3DData, selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis, delta: number): Model3DData {
  if (!Number.isFinite(delta) || tool === 'scale' && delta <= 0) throw new Error('Invalid 3D transform gesture.')
  const limit = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
  if (selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) {
    if (tool === 'scale') return data
    return updateSceneObject(data, selection.nodeId, object => {
      if (tool === 'move') return moveModelScenePivot(object, 'position',
        { ...object.position, [axis]: limit(object.position[axis] + delta, -1e6, 1e6) })
      return object.kind === 'camera' ? rotateSceneCamera(object, axis, delta) : rotateSceneLight(object, axis, delta)
    })
  }
  if (selection.instanceId === SHAPE_SELECTION_INSTANCE) return updateNativeShape(data, selection.nodeId, object => {
    if (tool === 'scale') return { ...object, scale: limit(object.scale * delta, .001, 1000) }
    const field = tool === 'move' ? 'position' : 'rotation'
    return { ...object, [field]: { ...object[field], [axis]: limit(object[field][axis] + delta, -1e5, 1e5) } }
  })
  if (selection.instanceId === PRIMITIVE_SELECTION_INSTANCE) return updatePrimitive(data, selection.nodeId, object => {
    if (tool === 'scale') return { ...object, scale: limit(object.scale * delta, .001, 1000) }
    const field = tool === 'move' ? 'position' : 'rotation'
    return { ...object, [field]: { ...object[field], [axis]: limit(object[field][axis] + delta, -1e5, 1e5) } }
  })
  const content = data.content, instance = content?.instances[selection.instanceId], node = instance?.nodes[selection.nodeId]
  if (!content || !instance || !node) throw new Error('Selected 3D node is no longer available.')
  const field = tool === 'move' ? 'position' : tool === 'rotate' ? 'rotation' : 'scale'
  const value = tool === 'scale' ? limit(node.scale[axis] * delta, .001, 1000)
    : limit(node[field][axis] + delta, -1e6, 1e6)
  return { ...data, content: { ...content, instances: { ...content.instances, [selection.instanceId]: {
    ...instance, nodes: { ...instance.nodes, [selection.nodeId]: { ...node, [field]: { ...node[field], [axis]: value } } },
  } } } }
}
