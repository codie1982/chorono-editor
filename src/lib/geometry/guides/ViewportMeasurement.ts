import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { PathDefinition } from '@/lib/geometry/PathCommand'
import { evaluateBezier } from '@/lib/geometry/bezier/curves'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'

export type MeasurementUnit = 'px' | 'cm' | 'in'
export type HelperKind = 'point' | 'box' | 'distance' | 'radius' | 'diameter' | 'angle' | 'tangent'
export interface ViewportCalibration { unit: MeasurementUnit; pixelsPerInch: number }
export interface ViewportHelper {
  id: string; kind: HelperKind; points: readonly Vec2[]; locked?: boolean; hidden?: boolean
}

export const defaultViewportCalibration: ViewportCalibration = { unit: 'px', pixelsPerInch: 96 }
export const helperPointCount: Record<HelperKind, number> = {
  point: 1, box: 2, distance: 2, radius: 2, diameter: 2, angle: 3, tangent: 2,
}
export const helperLabels: Record<HelperKind, string> = {
  point: 'Point', box: 'Box', distance: 'Distance', radius: 'Radius', diameter: 'Diameter', angle: 'Angle', tangent: 'Tangent',
}

/** Convert composition pixels to the calibrated unit and back. Zoom only
 * affects overlay placement. Calibration is pixels per physical inch. */
export function pixelsPerUnit(calibration: ViewportCalibration): number {
  return calibration.unit === 'px' ? 1 : calibration.pixelsPerInch / (calibration.unit === 'cm' ? 2.54 : 1)
}

/** Display finite distances without claiming more than three fractional digits. */
export function formatViewportLength(px: number, calibration: ViewportCalibration): string {
  return Number((px / pixelsPerUnit(calibration)).toFixed(3)) + ' ' + calibration.unit
}

/** Return finite authoring targets in composition pixels. A box contributes
 * its center, corners and edge midpoints; hiding removes all its targets. */
export function guideHelperTargets(helpers: readonly ViewportHelper[]): { point: Vec2; kind: HelperKind }[] {
  return helpers.filter(item => !item.hidden).flatMap<{ point: Vec2; kind: HelperKind }>(({ kind, points }) => {
    if (kind === 'box') {
      const [a, b] = points
      const xs = [a.x, (a.x + b.x) / 2, b.x], ys = [a.y, (a.y + b.y) / 2, b.y]
      return xs.flatMap(x => ys.map(y => ({ point: { x, y }, kind })))
    }
    return (kind === 'tangent' ? points.slice(-1) : points).map(point => ({ point, kind }))
  })
}

/** Smallest of the two angles in degrees or null for a zero-length ray. */
export function helperAngle(a: Vec2, vertex: Vec2, b: Vec2): number | null {
  const x = { x: a.x - vertex.x, y: a.y - vertex.y }, y = { x: b.x - vertex.x, y: b.y - vertex.y }
  if (Math.hypot(x.x, x.y) <= 1e-8 || Math.hypot(y.x, y.y) <= 1e-8) return null
  return Math.atan2(Math.abs(x.x * y.y - x.y * y.x), x.x * y.x + x.y * y.y) * 180 / Math.PI
}

/** Tangencies to a true circle are analytic. An interior point has none,
 * while a point on the circle has exactly one contact. Coordinates share the
 * circle's space. Passing through an affine map preserves tangency. */
export function circleTangencies(center: Vec2, radius: number, origin: Vec2): Vec2[] {
  const dx = origin.x - center.x, dy = origin.y - center.y, distance = Math.hypot(dx, dy)
  if (!Number.isFinite(distance) || radius <= 0 || distance < radius - 1e-8) return []
  const angle = Math.atan2(dy, dx), offset = Math.acos(Math.min(1, radius / distance))
  const angles = offset < 1e-8 ? [angle] : [angle - offset, angle + offset]
  return angles.map(value => ({ x: center.x + radius * Math.cos(value), y: center.y + radius * Math.sin(value) }))
}

/** Locate up to 64 finite Bézier tangencies to an external composition point.
 * Solve cross(P(t) - origin, P'(t)) = 0 with a bounded sampling/bisection
 * search. Curves with stationary derivatives are discarded. An even
 * multiplicity root away from a sample or tightly grouped roots can be
 * missed; the tool exposes the found candidates for explicit selection. */
export function pathTangencies(path: PathDefinition, matrix: Matrix2D, origin: Vec2): Vec2[] {
  const result: Vec2[] = []
  let current: Vec2 | undefined
  const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x
  for (const command of path.commands.slice(0, 512)) {
    if (command.type === 'Z') { current = undefined; continue }
    const end = matrix.applyToPoint(command)
    if (current && (command.type === 'Q' || command.type === 'C')) {
      const controls = [current, matrix.applyToPoint({ x: command.x1, y: command.y1 })]
      if (command.type === 'C') controls.push(matrix.applyToPoint({ x: command.x2, y: command.y2 }))
      controls.push(end)
      const derivative = controls.slice(1).map((point, index) => ({
        x: point.x - controls[index].x, y: point.y - controls[index].y,
      }))
      const value = (t: number) => {
        const point = evaluateBezier(controls, t)
        return cross({ x: point.x - origin.x, y: point.y - origin.y }, evaluateBezier(derivative, t))
      }
      const add = (t: number) => {
        const point = evaluateBezier(controls, t), tangent = evaluateBezier(derivative, t)
        if (Math.hypot(tangent.x, tangent.y) <= 1e-8 ||
            result.some(other => Math.hypot(other.x - point.x, other.y - point.y) < 0.01)) return
        result.push(point)
      }
      let a = 0, fa = value(a)
      for (let step = 1; step <= 48 && result.length < 64; step++) {
        const b = step / 48, fb = value(b)
        if (Math.abs(fa) < 1e-8 && Math.abs(fb) >= 1e-8) add(a)
        if (fa * fb < 0) {
          let lo = a, hi = b
          for (let i = 0; i < 24; i++) {
            const mid = (lo + hi) / 2
            if (value(mid) * fa > 0) lo = mid
            else hi = mid
          }
          add((lo + hi) / 2)
        }
        if (step === 48 && Math.abs(fb) < 1e-8 && Math.abs(fa) >= 1e-8) add(b)
        a = b
        fa = fb
      }
    }
    current = end
  }
  return result
}
