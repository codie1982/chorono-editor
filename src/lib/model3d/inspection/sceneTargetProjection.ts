import { cameraScreenAxes } from './cameraNavigation'
import type { ModelGizmo, ModelViewCamera } from './types'
import type { ScenePoint } from '../source/modelSceneObjects'
import { projectModelGizmoAxes } from './projectModelGizmo'

export interface ProjectedScenePoint {
  x: number
  y: number
  depth: number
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
    y: height / 2 - (x * up.x + y * up.y + z * up.z) / metresPerPixel, depth, metresPerPixel, right, up }
}

/** Build a world-axis gizmo in CSS pixels at a scene object's true depth.
 * The local perspective derivative handles off-axis points without probing
 * a unit endpoint past the camera clip plane. An axis aligned with the view
 * receives a distinct diagonal handle and uses the point's depth scale. */
export function scenePointGizmo(point: ProjectedScenePoint, view: ModelViewCamera,
  width: number, height: number): ModelGizmo {
  const { right, up, depth, metresPerPixel } = point
  const forward = { x: right.y * up.z - right.z * up.y, y: right.z * up.x - right.x * up.z, z: right.x * up.y - right.y * up.x }
  const offsetX = view.projection === 'orthographic' ? 0 : (point.x - width / 2) / depth
  const offsetY = view.projection === 'orthographic' ? 0 : (point.y - height / 2) / depth
  const handles = projectModelGizmoAxes({ x: point.x, y: point.y }, axis => {
    const x = right[axis] / metresPerPixel + offsetX * forward[axis]
    const y = -up[axis] / metresPerPixel + offsetY * forward[axis]
    return Math.hypot(x, y) * metresPerPixel > .025 ? { x: point.x + x, y: point.y + y } : point
  })
  for (const axis of ['x', 'y', 'z'] as const) {
    if (handles.unitsPerHandle[axis]) continue
    handles.axes[axis] = { x: point.x - 46, y: point.y + 46 }
    handles.unitsPerHandle[axis] = 65 * metresPerPixel
  }
  return { ...handles, screenRadius: 65, localUnitsPerPresentation: 1 }
}

/** Apply a CSS drag from its fixed baseline in the plane facing the viewport.
 * The same conversion handles perspective, ortho and rolled views. Clamp to
 * the portable source's world coordinate limits before model validation. */
export function moveScenePointInView(point: ScenePoint, projection: ProjectedScenePoint, dx: number, dy: number): ScenePoint {
  const move = (axis: keyof ScenePoint) => Math.max(-1e6, Math.min(1e6, point[axis]
    + (projection.right[axis] * dx - projection.up[axis] * dy) * projection.metresPerPixel))
  return { x: move('x'), y: move('y'), z: move('z') }
}
