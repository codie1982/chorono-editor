import { MathUtils, Vector3 } from 'three'
import { SHAPE_SELECTION_INSTANCE, updateNativeShape } from '../modeling/creation/nativeShapeSource'
import type { Model3DData } from '../types'
import type { ModelSelection } from './types'
import { PRIMITIVE_SELECTION_INSTANCE, updatePrimitive } from '../modeling/poly/primitiveSource'
import { SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject, type ModelSceneObject, type ScenePoint } from '../source/modelSceneObjects'
import { dragCameraPosition, dragCameraTarget, rotateSceneCamera } from '../source/modelCameraAim'
import { dragLightPosition, dragLightTarget, effectiveSceneLightTarget, rotateSceneLight } from '../source/modelLightAim'
import { MODEL_INSTANCE_NODE_ID } from './modelSelection'
import { withModelContent } from '../content/modelContent'
import type { ModelInventory } from '../content/types'

export type ModelScenePivot = 'position' | 'target'

/** Read the handle in scene-world metres. Old point lights with a coincident
 * target retain their source while the editor supplies a usable aim guide. */
export function modelScenePivot(object: ModelSceneObject, pivot: ModelScenePivot): ScenePoint {
  if (object.kind === 'point') return object.position
  return pivot === 'target' && object.kind === 'light' ? effectiveSceneLightTarget(object) : object[pivot]
}

/** Write one absolute scene-world point using the camera or light's aim
 * invariant. The caller owns validation, history and selection state. */
export function moveModelScenePivot(object: ModelSceneObject, pivot: ModelScenePivot, point: ScenePoint): ModelSceneObject {
  if (object.kind === 'point') return { ...object, position: point }
  if (object.kind === 'camera') return pivot === 'position' ? dragCameraPosition(object, point) : dragCameraTarget(object, point)
  return pivot === 'position' ? dragLightPosition(object, point) : dragLightTarget(object, point)
}

import type { ModelVector } from '../content/types'
import { modelAxes, modelSceneBasis, orientModelRotation, type ModelAxis } from './modelTransformSpace'

export type ModelTransformTool = 'move' | 'rotate' | 'scale'
export type { ModelAxis } from './modelTransformSpace'
export interface ModelTransformBasis { direction?: ModelVector; uniformScale?: boolean }

const limit = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/** Translate in an editable parent coordinate system, with per-component bounds. */
function translatePosition(value: ModelVector, direction: ModelVector, delta: number, max: number): ModelVector {
  return { x: limit(value.x + direction.x * delta, -max, max), y: limit(value.y + direction.y * delta, -max, max),
    z: limit(value.z + direction.z * delta, -max, max) }
}

/** Apply one 3D gizmo sample to detached source. Move deltas use source units
 * (scene-local metres on an assembly), rotation uses degrees, and scale uses
 * positive factors. Scale is uniform on an assembly or primitive and axis-specific
 * on an imported node. The prepared primary inventory lazily hydrates legacy
 * imports on the first non-neutral sample. Missing targets fail without mutation. */
export function transformSelection(data: Model3DData, selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis,
  delta: number, primaryInventory?: ModelInventory, basis?: ModelTransformBasis): Model3DData {
  if (!Number.isFinite(delta) || tool === 'scale' && delta <= 0) throw new Error('Invalid 3D transform gesture.')
  const direction = basis?.direction ?? modelSceneBasis[axis]
  if (!modelAxes.every(component => Number.isFinite(direction[component]))) throw new Error('Invalid 3D transform axis.')
  const rotate = (value: ModelVector, max: number) => basis?.direction && delta !== 0
    ? translatePosition(orientModelRotation(value, direction, delta), direction, 0, max)
    : { ...value, [axis]: limit(value[axis] + delta, -max, max) }
  if (selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) {
    if (tool === 'scale') return data
    return updateSceneObject(data, selection.nodeId, object => {
      if (tool === 'move') return moveModelScenePivot(object, 'position',
        translatePosition(object.position, direction, delta, 1e6))
      if (object.kind === 'point') return object
      return object.kind === 'camera' ? rotateSceneCamera(object, basis?.direction ?? axis, delta) : rotateSceneLight(object, axis, delta)
    })
  }
  if (selection.instanceId === SHAPE_SELECTION_INSTANCE) return updateNativeShape(data, selection.nodeId, object => {
    if (tool === 'scale') return { ...object, scale: limit(object.scale * delta, .001, 1000) }
    return tool === 'move' ? { ...object, position: translatePosition(object.position, direction, delta, 1e5) }
      : { ...object, rotation: rotate(object.rotation, 1e5) }
  })
  if (selection.instanceId === PRIMITIVE_SELECTION_INSTANCE) return updatePrimitive(data, selection.nodeId, object => {
    if (tool === 'scale') return { ...object, scale: limit(object.scale * delta, .001, 1000) }
    return tool === 'move' ? { ...object, position: translatePosition(object.position, direction, delta, 1e5) }
      : { ...object, rotation: rotate(object.rotation, 1e5) }
  })
  const base = !data.content && primaryInventory && data.assetId && selection.instanceId === 'primary'
    ? withModelContent(data, primaryInventory) : data
  const content = base.content, instance = content?.instances[selection.instanceId]
  if (!content || !instance) throw new Error('Selected 3D model is no longer available.')
  const neutral = delta === (tool === 'scale' ? 1 : 0)
  if (selection.nodeId === MODEL_INSTANCE_NODE_ID) {
    if (neutral) return data
    if (instance.frozen) throw new Error('Unfreeze the imported model before transforming it.')
    const field = tool === 'move' ? 'position' : 'rotation'
    const placement = tool === 'scale' ? { scale: limit(instance.scale * delta, .001, 1000) }
      : { [field]: tool === 'move' ? translatePosition(instance.position, direction, delta, 1e6) : rotate(instance.rotation, 1e6) }
    return { ...base, content: { ...content, instances: { ...content.instances, [selection.instanceId]: { ...instance, ...placement } } } }
  }
  const node = instance.nodes[selection.nodeId]
  if (!node) throw new Error('Selected 3D node is no longer available.')
  if (neutral) return data
  const field = tool === 'move' ? 'position' : tool === 'rotate' ? 'rotation' : 'scale'
  const value = tool === 'move' ? translatePosition(node.position, direction, delta, 1e6)
    : tool === 'rotate' ? rotate(node.rotation, 1e6) : basis?.uniformScale
      ? { x: limit(node.scale.x * delta, .001, 1000), y: limit(node.scale.y * delta, .001, 1000), z: limit(node.scale.z * delta, .001, 1000) }
      : { ...node.scale, [axis]: limit(node.scale[axis] * delta, .001, 1000) }
  return { ...base, content: { ...content, instances: { ...content.instances, [selection.instanceId]: {
    ...instance, nodes: { ...instance.nodes, [selection.nodeId]: { ...node, [field]: value } },
  } } } }
}
