import { Euler, Matrix4, Ray, Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { ModelViewCamera } from '../../inspection/types'
import { cameraScreenAxes } from '../../inspection/cameraNavigation'
import { modelScenePlacementMatrix } from '../object-tools/modelPlacementMatrix'
import type { Model3DData } from '../../types'

export type ConstructionPlane = 'xy' | 'xz' | 'yz'
export interface ConstructionView { camera: ModelViewCamera; width: number; height: number; near: number; far: number; data: Model3DData }
const v = (p: ModelVector) => new Vector3(p.x, p.y, p.z)
/** Right-handed construction frames in scene-local metres; the editor remains Y-up. */
export function constructionFrame(plane: ConstructionPlane) {
  return plane === 'xy' ? { u: new Vector3(1, 0, 0), v: new Vector3(0, 1, 0), n: new Vector3(0, 0, 1) }
    : plane === 'xz' ? { u: new Vector3(1, 0, 0), v: new Vector3(0, 0, -1), n: new Vector3(0, 1, 0) }
      : { u: new Vector3(0, 1, 0), v: new Vector3(0, 0, 1), n: new Vector3(1, 0, 0) }
}
/** Ray through CSS pixels, transformed through the explicit scene placement.
 * Orthographic rays have varying origins. No renderer or GPU state is borrowed. */
export function constructionRay(view: ConstructionView, x: number, y: number): Ray {
  const { camera: c, width: w, height: h } = view, axes = cameraScreenAxes(c)
  const right = v(axes.right), up = v(axes.up), back = right.clone().cross(up)
  const eye = new Vector3(c.targetX, c.targetY, c.targetZ).addScaledVector(back, c.distance)
  const scale = c.projection === 'orthographic' ? c.orthoHeight / h : 2 * Math.tan(c.fov * Math.PI / 360) / h
  const delta = right.multiplyScalar((x - w / 2) * scale).addScaledVector(up, (h / 2 - y) * scale)
  const ray = c.projection === 'orthographic' ? new Ray(eye.add(delta), back.negate()) : new Ray(eye, delta.sub(back).normalize())
  return ray.applyMatrix4(modelScenePlacementMatrix(view.data).invert())
}
/** Intersect an axis-aligned plane at the supplied scene-local depth in metres.
 * The origin is the default for existing creation tools. Invalid depths,
 * parallel rays and points outside the camera clip range have no sample. */
export function constructionPoint(view: ConstructionView, plane: ConstructionPlane, x: number, y: number, offset = 0): ModelVector | undefined {
  if (!Number.isFinite(offset)) return undefined
  const ray = constructionRay(view, x, y), n = constructionFrame(plane).n, denominator = n.dot(ray.direction)
  if (Math.abs(denominator) < 1e-8) return undefined
  const t = (offset - n.dot(ray.origin)) / denominator
  if (t < 0) return undefined
  const point = ray.at(t, new Vector3()), world = point.clone().applyMatrix4(modelScenePlacementMatrix(view.data))
  const axes = cameraScreenAxes(view.camera), back = v(axes.right).cross(v(axes.up))
  const depth = view.camera.distance - world.sub(new Vector3(view.camera.targetX, view.camera.targetY, view.camera.targetZ)).dot(back)
  return depth >= view.near && depth <= view.far ? { x: point.x, y: point.y, z: point.z } : undefined
}
/** Closest ray/normal-axis parameter. A collapsed axis returns undefined so
 * callers can use their frozen screen-height fallback without division noise. */
export function constructionHeight(view: ConstructionView, plane: ConstructionPlane, base: ModelVector, x: number, y: number): number | undefined {
  const n = constructionFrame(plane).n, axes = cameraScreenAxes(view.camera)
  const back = v(axes.right).cross(v(axes.up)), worldNormal = n.clone().transformDirection(modelScenePlacementMatrix(view.data))
  // Perspective rays diverge away from the image centre even in a top view.
  // Choose the axial fallback from the camera/frame, not the pointer's ray.
  if (Math.abs(back.dot(worldNormal)) > .995) return undefined
  const ray = constructionRay(view, x, y), d = ray.direction.dot(n), denominator = 1 - d * d
  if (denominator < .005) return undefined
  const offset = ray.origin.clone().sub(v(base))
  return (offset.dot(n) - d * offset.dot(ray.direction)) / denominator
}
/** Proper XYZ Euler rotation from a construction frame. Signed heights flip
 * local +Y while retaining a positive determinant; cone bases stay anchored. */
export function constructionRotation(plane: ConstructionPlane, negative = false, shape = false, direction?: ModelVector): ModelVector {
  const f = constructionFrame(plane), u = direction ? v(direction).normalize() : f.u
  const y = shape ? f.n.clone().cross(u) : f.n.multiplyScalar(negative ? -1 : 1)
  const z = u.clone().cross(y), e = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(u, y, z), 'XYZ')
  return { x: e.x * 180 / Math.PI || 0, y: e.y * 180 / Math.PI || 0, z: e.z * 180 / Math.PI || 0 }
}

/** Return opposite rectangular corners in scene-local metres from two
 * coplanar points. Square uses the larger projected extent and preserves
 * each component's sign, using the positive axis for zero. Centered mirrors
 * the constrained endpoint about the original press point. A zero drag
 * stays a zero-size draft for the caller's minimum-dimension validation. */
export function rectangularCreationBase(plane: ConstructionPlane, anchor: ModelVector, point: ModelVector, square: boolean, centered: boolean) {
  if (!square && !centered) return { start: anchor, end: point }
  const delta = new Vector3(point.x - anchor.x, point.y - anchor.y, point.z - anchor.z)
  if (square) {
    const { u, v } = constructionFrame(plane), du = delta.dot(u), dv = delta.dot(v)
    const side = Math.max(Math.abs(du), Math.abs(dv))
    delta.copy(u).multiplyScalar(du < 0 ? -side : side).addScaledVector(v, dv < 0 ? -side : side)
  }
  return {
    start: centered ? { x: anchor.x - delta.x, y: anchor.y - delta.y, z: anchor.z - delta.z } : anchor,
    end: square ? { x: anchor.x + delta.x, y: anchor.y + delta.y, z: anchor.z + delta.z } : point,
  }
}
