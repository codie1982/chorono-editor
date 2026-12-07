import { wrapAngle180 } from '../geometry/CoordinateSystem'
import { angleDegFromPivot } from '../canvas/math/rotateMath'
import { Matrix2D } from '../geometry/Matrix2D'
import type { Vec2 } from '../geometry/CoordinateSystem'
import type { Mesh2DTextureTransform } from '../types/mesh2d'

export type MeshTextureHandle = 'move' | 'scale' | 'scaleX' | 'scaleY' | 'rotate'
export type MeshTexturePlacementPatch = Partial<Pick<Mesh2DTextureTransform, 'offsetX' | 'offsetY' | 'scaleX' | 'scaleY' | 'rotationDeg'>>

/** Solve a gesture in rest-local pixels about the displayed texture pivot.
 * Undo the texture rotation to resolve independent scale axes. Corners project
 * onto their start ray for uniform scale; axis handles project onto a single
 * component. The old image-tool radial scale remains available for legacy rows.
 * Rotation samples unwrap incrementally across ±180° and ignore the pivot. */
export function beginMeshTextureGizmoDrag(handle: MeshTextureHandle, start: Vec2, pivot: Vec2,
  transform: Mesh2DTextureTransform, legacy: boolean): ((local: Vec2) => MeshTexturePlacementPatch) | null {
  const inverseRotation = Matrix2D.rotation(-transform.rotationDeg)
  const relative = (point: Vec2) => inverseRotation.applyToVector({ x: point.x - pivot.x, y: point.y - pivot.y })
  const axisStart = relative(start)
  const lengthSquared = axisStart.x ** 2 + axisStart.y ** 2
  const axis = handle === 'scaleX' ? 'x' : handle === 'scaleY' ? 'y' : undefined
  if (handle !== 'move' && lengthSquared < 1e-12 || axis && Math.abs(axisStart[axis]) < 1e-6) return null
  let previousAngle = angleDegFromPivot(pivot.x, pivot.y, start.x, start.y)
  let rotation = 0
  return local => {
    if (handle === 'move') return { offsetX: transform.offsetX + local.x - start.x, offsetY: transform.offsetY + local.y - start.y }
    if (handle === 'rotate') {
      if (Math.hypot(local.x - pivot.x, local.y - pivot.y) > 1e-6) {
        const angle = angleDegFromPivot(pivot.x, pivot.y, local.x, local.y)
        rotation += wrapAngle180(angle - previousAngle)
        previousAngle = angle
      }
      return { rotationDeg: transform.rotationDeg + rotation }
    }
    const point = relative(local)
    if (axis) {
      const factor = Math.max(.01, point[axis] / axisStart[axis])
      return axis === 'x' ? { scaleX: transform.scaleX * factor } : { scaleY: transform.scaleY * factor }
    }
    const ratio = legacy ? Math.sqrt((point.x ** 2 + point.y ** 2) / lengthSquared)
      : (point.x * axisStart.x + point.y * axisStart.y) / lengthSquared
    const factor = Math.max(.01, ratio)
    return { scaleX: transform.scaleX * factor, scaleY: transform.scaleY * factor }
  }
}
