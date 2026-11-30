import { cameraScreenAxes } from './cameraNavigation'
import type { ModelViewCamera } from './types'
import type { ScenePoint } from '../source/modelSceneObjects'

export interface ProjectedScenePoint {
  x: number
  y: number
  metresPerPixel: number
  right: ScenePoint
  up: ScenePoint
}

/** Project a world point into a CSS-pixel viewport using its Y-up camera and
 * clipping planes. In a perspective view the drag scale is measured at the
 * point's depth, not at the camera pivot. No DOM or renderer handles escape. */
export function projectScenePoint(point: ScenePoint, view: ModelViewCamera, width: number, height: number,
  clipNear: number, clipFar: number): ProjectedScenePoint | undefined {
  if (width <= 0 || height <= 0) return undefined
  const { right, up } = cameraScreenAxes(view)
  const x = point.x - view.targetX, y = point.y - view.targetY, z = point.z - view.targetZ
  const depth = view.distance - (x * (right.y * up.z - right.z * up.y)
    + y * (right.z * up.x - right.x * up.z) + z * (right.x * up.y - right.y * up.x))
  if (depth < clipNear || depth > clipFar) return undefined
  const metresPerPixel = (view.projection === 'orthographic' ? view.orthoHeight : 2 * depth * Math.tan(view.fov * Math.PI / 360)) / height
  return { x: width / 2 + (x * right.x + y * right.y + z * right.z) / metresPerPixel,
    y: height / 2 - (x * up.x + y * up.y + z * up.z) / metresPerPixel, metresPerPixel, right, up }
}

/** Apply a CSS drag from its fixed baseline in the plane facing the viewport.
 * The same conversion handles perspective, ortho and rolled views. Clamp to
 * the portable source's world coordinate limits before model validation. */
export function moveScenePointInView(point: ScenePoint, projection: ProjectedScenePoint, dx: number, dy: number): ScenePoint {
  const move = (axis: keyof ScenePoint) => Math.max(-1e6, Math.min(1e6, point[axis]
    + (projection.right[axis] * dx - projection.up[axis] * dy) * projection.metresPerPixel))
  return { x: move('x'), y: move('y'), z: move('z') }
}
