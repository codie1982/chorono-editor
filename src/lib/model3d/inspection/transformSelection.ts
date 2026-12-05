import { MathUtils, Vector3 } from 'three'
import { SHAPE_SELECTION_INSTANCE, updateNativeShape } from '../modeling/creation/nativeShapeSource'
import type { Model3DData } from '../types'
import type { ModelSelection } from './types'
import { PRIMITIVE_SELECTION_INSTANCE, updatePrimitive } from '../modeling/poly/primitiveSource'
import { MIN_SCENE_AIM_DISTANCE, SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject } from '../source/modelSceneObjects'
import { positionSceneCamera, rotateFreeCamera } from '../source/modelCameraAim'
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

/** Apply one 3D gizmo sample to detached source. Move deltas are local model
 * units, rotate deltas are degrees and scale deltas are positive factors.
 * Primitive scale is uniform in v4; imported nodes have XYZ scale. No input is
 * mutated, and missing selections fail before the draft command is prepared. */
export function transformSelection(data: Model3DData, selection: ModelSelection, tool: ModelTransformTool, axis: ModelAxis, delta: number, basis?: ModelTransformBasis): Model3DData {
  if (!Number.isFinite(delta) || tool === 'scale' && delta <= 0) throw new Error('Invalid 3D transform gesture.')
  const direction = basis?.direction ?? modelSceneBasis[axis]
  if (!modelAxes.every(component => Number.isFinite(direction[component]))) throw new Error('Invalid 3D transform axis.')
  const rotate = (value: ModelVector, max: number) => basis?.direction && delta !== 0
    ? translatePosition(orientModelRotation(value, direction, delta), direction, 0, max)
    : { ...value, [axis]: limit(value[axis] + delta, -max, max) }
  if (selection.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) return updateSceneObject(data, selection.nodeId, object => {
    if (tool === 'move') {
      const position = translatePosition(object.position, direction, delta, 1e5)
      if (object.kind === 'camera') {
        const moved = positionSceneCamera(object, position)
        return Math.hypot(position.x - moved.target.x, position.y - moved.target.y, position.z - moved.target.z) >= MIN_SCENE_AIM_DISTANCE ? moved : object
      }
      return { ...object, position, target: { x: object.target.x + position.x - object.position.x,
        y: object.target.y + position.y - object.position.y, z: object.target.z + position.z - object.position.z } }
    }
    if (object.kind === 'camera' && object.aim === 'free') {
      return tool === 'rotate' ? rotateFreeCamera(object, direction, delta) : object
    }
    const moved = new Vector3(object.position.x - object.target.x, object.position.y - object.target.y, object.position.z - object.target.z)
    if (tool === 'scale') moved.multiplyScalar(delta)
    else moved.applyAxisAngle(new Vector3(direction.x, direction.y, direction.z).normalize(), MathUtils.degToRad(delta))
    if (object.kind === 'light' && object.lightType === 'area' && tool === 'rotate') {
      return { ...object, target: { x: object.position.x - moved.x, y: object.position.y - moved.y, z: object.position.z - moved.z } }
    }
    return { ...object, position: { x: object.target.x + moved.x, y: object.target.y + moved.y, z: object.target.z + moved.z } }
  })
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
  const content = data.content, instance = content?.instances[selection.instanceId], node = instance?.nodes[selection.nodeId]
  if (!content || !instance || !node) throw new Error('Selected 3D node is no longer available.')
  const field = tool === 'move' ? 'position' : tool === 'rotate' ? 'rotation' : 'scale'
  const value = tool === 'move' ? translatePosition(node.position, direction, delta, 1e6)
    : tool === 'rotate' ? rotate(node.rotation, 1e6) : basis?.uniformScale
      ? { x: limit(node.scale.x * delta, .001, 1000), y: limit(node.scale.y * delta, .001, 1000), z: limit(node.scale.z * delta, .001, 1000) }
      : { ...node.scale, [axis]: limit(node.scale[axis] * delta, .001, 1000) }
  return { ...data, content: { ...content, instances: { ...content.instances, [selection.instanceId]: {
    ...instance, nodes: { ...instance.nodes, [selection.nodeId]: { ...node, [field]: value } },
  } } } }
}
