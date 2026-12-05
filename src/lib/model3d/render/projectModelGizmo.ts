import type { ModelGizmo } from '../inspection/types'
import { Matrix4, Quaternion, Vector3, type Camera, type Object3D } from 'three'
import { modelAxes, modelSceneBasis, type ModelAxisBasis, type ModelTransformSpace } from '../inspection/modelTransformSpace'

type ScreenPoint = ModelGizmo['origin']

/** Convert projected unit endpoints into constant-length CSS handles and the inverse local-unit drag scale. */
export function projectModelGizmoAxes(origin: ScreenPoint, unitEnd: (axis: 'x' | 'y' | 'z') => ScreenPoint): Pick<ModelGizmo, 'origin' | 'axes' | 'unitsPerHandle'> {
  const axes = {} as ModelGizmo['axes'], unitsPerHandle = {} as ModelGizmo['unitsPerHandle']
  for (const axis of modelAxes) {
    const end = unitEnd(axis), dx = end.x - origin.x, dy = end.y - origin.y, length = Math.hypot(dx, dy)
    const factor = Number.isFinite(length) && length > .001 ? 65 / length : 0
    axes[axis] = factor ? { x: origin.x + dx * factor, y: origin.y + dy * factor } : origin
    unitsPerHandle[axis] = factor
  }
  return { origin, axes, unitsPerHandle }
}

/** Compose the authored rotations without folding ancestor scale into the basis. */
function worldRotation(node: Object3D | null) {
  const result = new Quaternion()
  for (let current = node; current; current = current.parent) result.premultiply(current.quaternion)
  return result.normalize()
}

/** Project an orthonormal world frame at a selected pivot and provide the
 * corresponding editable coordinates. Object translation/rotation use the
 * parent pose, while component translation uses full mesh-local space. */
export function projectOrientedModelGizmo(node: Object3D, camera: Camera, width: number, height: number,
  space: ModelTransformSpace, pivot?: Vector3): Omit<ModelGizmo, 'screenRadius' | 'localUnitsPerPresentation'> {
  const position = pivot ? node.localToWorld(pivot.clone()) : node.getWorldPosition(new Vector3())
  const sourceMatrix = pivot ? node.matrixWorld : node.parent?.matrixWorld ?? new Matrix4()
  const sourceInverse = sourceMatrix.clone().invert()
  const objectOrientation = worldRotation(node)
  const worldOrientation = space === 'view' ? worldRotation(camera) : space === 'local' ? objectOrientation : undefined
  const rotationInverse = worldRotation(pivot ? node : node.parent).invert(), objectRotationInverse = objectOrientation.clone().invert()
  const sourceAxes = {} as ModelAxisBasis, worldAxes = {} as ModelAxisBasis, rotationAxes = {} as ModelAxisBasis
  const scaleAxes: NonNullable<ModelGizmo['scaleAxes']> = {}
  const project = (point: Vector3) => { point.project(camera); return { x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2 } }
  const worldOffset = new Vector3()
  const handle = projectModelGizmoAxes(project(position.clone()), axis => {
    const direction = worldOffset.set(0, 0, 0); direction[axis] = 1
    if (worldOrientation) direction.applyQuaternion(worldOrientation)
    worldAxes[axis] = { x: direction.x, y: direction.y, z: direction.z }
    const rotationAxis = direction.clone().applyQuaternion(rotationInverse)
    rotationAxes[axis] = { x: rotationAxis.x, y: rotationAxis.y, z: rotationAxis.z }
    const local = direction.clone().applyQuaternion(objectRotationInverse)
    // Source has TRS channels. An off-axis change would introduce shear, so
    // only coincident scales are axis-specific. Other handles scale uniformly.
    scaleAxes[axis] = modelAxes.find(component => Math.abs(local[component]) > 1 - 1e-8)
    const step = direction.clone().transformDirection(sourceInverse)
    sourceAxes[axis] = step.lengthSq() > 0 ? { x: step.x, y: step.y, z: step.z } : modelSceneBasis[axis]
    const origin = position.clone().applyMatrix4(sourceInverse)
    return project(origin.add(step).applyMatrix4(sourceMatrix))
  })
  if (space === 'view') {
    // A depth handle has no reliable projected length. Reuse the stronger
    // screen-plane calibration for a vertical depth drag at this pivot.
    handle.axes.z = handle.origin
    handle.unitsPerHandle.z = Math.min(handle.unitsPerHandle.x || Infinity, handle.unitsPerHandle.y || Infinity)
    if (!Number.isFinite(handle.unitsPerHandle.z)) handle.unitsPerHandle.z = 0
  }
  return { ...handle, sourceAxes, worldAxes, rotationAxes, scaleAxes, transformSpace: space }
}
