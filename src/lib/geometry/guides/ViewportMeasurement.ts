import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { PathDefinition } from '@/lib/geometry/PathCommand'
import { evaluateBezier } from '@/lib/geometry/bezier/curves'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { distToSegmentSq } from '../segmentDistance'

export type MeasurementUnit = 'px' | 'cm' | 'in'
export type PhysicsHelperKind = 'ground' | 'collider' | 'gravity' | 'wind'
export type HelperKind = 'point' | 'box' | 'circle' | 'ellipse' | 'triangle' | 'polygon' | 'distance' | 'radius' | 'diameter' | 'angle' | 'guideLine' | 'tangent' | PhysicsHelperKind
export interface ViewportCalibration { unit: MeasurementUnit; pixelsPerInch: number }
/** Optional linked surface for Collider, or explicit SI acceleration and
 * composition-pixel influence radius for a directional force helper. */
export interface PhysicsHelperSettings {
  layerId?: string
  magnitude?: number
  radiusPx?: number
}
export interface ViewportHelper {
  id: string; kind: HelperKind; points: readonly Vec2[]; locked?: boolean; hidden?: boolean; color?: string; physics?: PhysicsHelperSettings
  name?: string
  circleLabels?: Partial<Record<CircleLabel, boolean>>
  linePurpose?: LinePurpose
  sides?: number
  lengthLocked?: boolean
  link?: import('./helperLinks').HelperLink
}

export const circleLabels = ['radius', 'diameter', 'circumference', 'area', 'center'] as const
export type CircleLabel = typeof circleLabels[number]
export const linePurposes = ['measurement', 'guide', 'construction'] as const
export type LinePurpose = typeof linePurposes[number]

/** Resolve annotation defaults without rewriting existing helper IDs, kinds or points. */
export function circleDisplay(helper: ViewportHelper): Record<CircleLabel, boolean> {
  return { radius: helper.kind === 'radius', diameter: helper.kind === 'diameter' || helper.kind === 'circle',
    center: true, area: false, circumference: false, ...helper.circleLabels }
}

/** Distance and Guide Line retain their original finite point pair until explicitly changed. */
export function linePurpose(helper: ViewportHelper): LinePurpose {
  return helper.linePurpose ?? (helper.kind === 'guideLine' ? 'guide' : 'measurement')
}

/** Show a human name independently of the reference key. Index is zero based. */
export function helperName(helper: ViewportHelper, index: number) {
  return helper.name ?? helperLabels[helper.kind] + ' ' + (index + 1)
}

export const defaultViewportCalibration: ViewportCalibration = { unit: 'px', pixelsPerInch: 96 }

/** Validate a scene override or a device preference with the same finite PPI limits. */
export function isViewportCalibration(value: unknown): value is ViewportCalibration {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { unit, pixelsPerInch } = value as Partial<ViewportCalibration>
  return (unit === 'px' || unit === 'in' || unit === 'cm') && typeof pixelsPerInch === 'number' &&
    Number.isFinite(pixelsPerInch) && pixelsPerInch >= 1 && pixelsPerInch <= 100000
}
export const defaultViewportHelperColor = '#fbbf24'
export const helperPointCount: Record<HelperKind, number> = {
  point: 1, box: 2, circle: 2, distance: 2, radius: 2, diameter: 2, angle: 3, guideLine: 2, tangent: 2,
  ellipse: 2, triangle: 3, polygon: 2,
  ground: 2, collider: 2, gravity: 2, wind: 2,
}
export const helperLabels: Record<HelperKind, string> = {
  point: 'Point', box: 'Box', circle: 'Circle', distance: 'Distance', radius: 'Radius', diameter: 'Diameter',
  ellipse: 'Ellipse', triangle: 'Triangle', polygon: 'Polygon',
  angle: 'Angle', guideLine: 'Guide Line', tangent: 'Tangent', ground: 'Ground', collider: 'Collider', gravity: 'Gravity', wind: 'Wind',
}

/** Presentation order shared by the Create menu, placement dock and explorer.
 * Stored helper kinds and array order in existing projects never change. */
export const helperCategories = [
  { title: 'Reference', kinds: ['point', 'guideLine'] },
  { title: 'Geometry', kinds: ['box', 'circle', 'ellipse', 'triangle', 'polygon'] },
  { title: 'Measurement', kinds: ['distance', 'angle'] },
  { title: 'Collision', kinds: ['ground', 'collider'] },
  { title: 'Force Fields', kinds: ['gravity', 'wind'] },
] as const satisfies readonly { title: string; kinds: readonly HelperKind[] }[]

/** Creation uses one Line and one Circle tool. Older records retain their names. */
export const helperToolLabels = { ...helperLabels, guideLine: 'Line' }

/** Convert composition pixels to the calibrated unit and back. Zoom only
 * affects overlay placement. Calibration is pixels per physical inch. */
export function pixelsPerUnit(calibration: ViewportCalibration): number {
  return calibration.unit === 'px' ? 1 : calibration.pixelsPerInch / (calibration.unit === 'cm' ? 2.54 : 1)
}

/** Convert square composition pixels to the displayed square unit without rounding. */
export function viewportArea(squarePixels: number, calibration: ViewportCalibration): number {
  return squarePixels / pixelsPerUnit(calibration) ** 2
}

/** Display finite distances without claiming more than three fractional digits. */
export function formatViewportLength(px: number, calibration: ViewportCalibration): string {
  return Number((px / pixelsPerUnit(calibration)).toFixed(3)) + ' ' + calibration.unit
}

export interface HelperPointTarget {
  point: Vec2
  kind: HelperKind
  helperId: string
  partId: string
  locked: boolean
}

/** Return finite authoring targets in composition pixels. A box contributes
 * its center, corners and edge midpoints; hiding removes all its targets. */
export function guideHelperTargets(helpers: readonly ViewportHelper[]): HelperPointTarget[] {
  return helpers.filter(item => !item.hidden).flatMap<HelperPointTarget>(({ id, kind, points, locked = false }) => {
    if (kind === 'box') {
      const [a, b] = points
      const xs = [a.x, (a.x + b.x) / 2, b.x], ys = [a.y, (a.y + b.y) / 2, b.y]
      return xs.flatMap((x, col) => ys.map((y, row) => ({
        point: { x, y }, kind, helperId: id, partId: 'box-' + col + '-' + row, locked,
      })))
    }
    return points.flatMap((point, i) => kind === 'tangent' && i === 0 ? [] :
      [{ point, kind, helperId: id, partId: 'point-' + i, locked }])
  })
}

export interface HelperCurveTarget { kind: 'circle' | 'guideLine'; first: Vec2; second: Vec2; helperId: string; locked: boolean; infinite?: boolean }

/** Borrow visible guide endpoints in composition pixels. The caller owns the
 * snapping tolerance; locking stops geometry edits but preserves snap targets. */
export function guideHelperCurves(helpers: readonly ViewportHelper[]): HelperCurveTarget[] {
  return helpers.flatMap<HelperCurveTarget>(helper => {
    const { id, kind, hidden, points, locked = false } = helper
    if (hidden) return []
    const base = { first: points[0], second: points[1], helperId: id, locked }
    if (kind === 'circle') return [{ ...base, kind }]
    if ((kind === 'guideLine' || kind === 'distance') && linePurpose(helper) !== 'measurement')
      return [{ ...base, kind: 'guideLine', ...(linePurpose(helper) === 'construction' && { infinite: true }) }]
    return []
  })
}

/** Nearest point on a circle circumference or a finite guide segment. A
 * circle center has no unique projection. Its center anchor remains a
 * separate point snap target. Coordinates and distance use composition px. */
export function nearestHelperCurvePoint(target: HelperCurveTarget, point: Vec2): Vec2 | undefined {
  const { first, second } = target
  const dx = second.x - first.x, dy = second.y - first.y
  if (target.kind === 'guideLine') {
    if (target.infinite) {
      const lengthSq = dx * dx + dy * dy
      if (lengthSq <= 1e-16) return undefined
      const t = ((point.x - first.x) * dx + (point.y - first.y) * dy) / lengthSq
      return { x: first.x + dx * t, y: first.y + dy * t }
    }
    const { t } = distToSegmentSq(point.x, point.y, first.x, first.y, second.x, second.y)
    return { x: first.x + dx * t, y: first.y + dy * t }
  }
  const x = point.x - first.x, y = point.y - first.y, distance = Math.hypot(x, y)
  if (distance < 1e-8) return undefined
  const scale = Math.hypot(dx, dy) / distance
  return { x: first.x + x * scale, y: first.y + y * scale }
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
export function pathTangencies(path: PathDefinition, matrix: Matrix2D, origin: Vec2, mode: 'tangent' | 'normal' = 'tangent'): Vec2[] {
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
        const v = evaluateBezier(derivative, t)
        return cross({ x: point.x - origin.x, y: point.y - origin.y }, mode === 'normal' ? { x: -v.y, y: v.x } : v)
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
