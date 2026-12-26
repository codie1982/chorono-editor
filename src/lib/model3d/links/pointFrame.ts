import { Matrix4, Vector3 } from 'three'
import type { Model3DData, Model3DResource } from '../types'
import type { ModelImportedPositionFrame, ModelResourceLookup, ModelSelection } from '../inspection/types'
import { SCENE_OBJECT_SELECTION_INSTANCE, type ModelScenePoint, type ScenePoint } from '../source/modelSceneObjects'

/** A Point is the only scene guide with an optional local reference frame. */
export function attachedPoint(data: Model3DData | undefined, selection: ModelSelection) {
  if (selection.instanceId !== SCENE_OBJECT_SELECTION_INSTANCE) return
  const point = data?.sceneObjects?.objects.find(o => o.id === selection.nodeId)
  return point?.kind === 'point' && point.parent ? point : undefined
}

/** Convert a position or a world-space drag displacement. Frame matrices are
 * column-major. Preserve scale and shear, rejecting singular inverse edits. */
export function pointInFrame(point: ScenePoint, frame?: readonly number[], inverse = false, delta = false): ScenePoint {
  if (!frame) return { ...point }
  const matrix = new Matrix4().fromArray(frame)
  if (inverse) {
    if (!matrix.determinant()) throw Error('Cannot edit a Point in a singular parent frame.')
    matrix.invert()
  }
  if (delta) matrix.setPosition(0, 0, 0)
  const { x, y, z } = new Vector3().copy(point).applyMatrix4(matrix)
  return { x, y, z }
}

/** Reuse the motion-path frame contract for parented helpers. No renderer
 * state is retained. Missing assets must not turn a local pivot into a world one. */
export function sampledPointFrame(point: ModelScenePoint, data: Model3DData, resource?: Model3DResource,
  lookup?: ModelResourceLookup): ModelImportedPositionFrame | undefined {
  if (!point.parent) return
  const parentToWorld = resource?.inspector?.pointParentMatrix?.(data, point.parent, lookup)
  if (!parentToWorld) return
  return { parentToWorld, world: pointInFrame(point.position, parentToWorld),
    editable: !point.frozen && !!new Matrix4().fromArray(parentToWorld).determinant() }
}
