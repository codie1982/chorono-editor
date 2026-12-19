import type { Vec2 } from '../CoordinateSystem'
import { assertSimpleRing, ringArea } from '../planar/contours'
import { helperAngle } from './ViewportMeasurement'

export type FixedPoint = 'start' | 'center' | 'end'
export type BoxConstraint = 'width' | 'height' | 'ratio'

/** Require a positive finite pixel length or area. Lock conflicts are surfaced
 * explicitly rather than silently replacing the requested constraint. */
function positive(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) throw new Error('Enter a positive finite measurement.')
  return value
}

/** Directed line, clockwise in the y-down composition coordinate system. */
export function lineMeasures(a: Vec2, b: Vec2) {
  const dx = b.x - a.x, dy = b.y - a.y
  return { dx, dy, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) * 180 / Math.PI }
}

/** Change length or heading in degrees without moving the chosen anchor.
 * A coincident initial pair uses positive X if no heading is supplied. */
export function setLineMeasures(a: Vec2, b: Vec2, values: { length?: number; angle?: number }, fixed: FixedPoint): [Vec2, Vec2] {
  const start = lineMeasures(a, b)
  const length = positive(values.length ?? start.length), angle = (values.angle ?? start.angle) * Math.PI / 180
  if (!Number.isFinite(angle)) throw new Error('Enter a finite angle.')
  const t = fixed === 'end' ? 1 : fixed === 'center' ? .5 : 0
  const x = a.x + t * start.dx, y = a.y + t * start.dy
  const dx = Math.cos(angle) * length, dy = Math.sin(angle) * length
  return [{ x: x - t * dx, y: y - t * dy }, { x: x + (1 - t) * dx, y: y + (1 - t) * dy }]
}

/** Dimensions from opposite corners, independent of initial drag quadrant. */
export function boxMeasures(a: Vec2, b: Vec2) {
  const width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y)
  return { width, height, area: width * height, perimeter: 2 * (width + height), diagonal: Math.hypot(width, height) }
}

/** Preserve one box dimension or aspect, orientation and first corner. */
export function setBoxArea(a: Vec2, b: Vec2, area: number, fixed: BoxConstraint): Vec2 {
  const { width, height } = boxMeasures(a, b)
  positive(area)
  if (!width || !height) throw new Error('Set both dimensions before locking width, height or ratio.')
  const w = fixed === 'width' ? width : fixed === 'height' ? area / height : Math.sqrt(area * width / height)
  return { x: a.x + Math.sign(b.x - a.x) * positive(w), y: a.y + Math.sign(b.y - a.y) * positive(area / w) }
}

/** Shared center/rim representation for Circle and old Radius/Diameter records. */
export function circleMeasures(a: Vec2, b: Vec2) {
  const radius = lineMeasures(a, b).length
  return { radius, diameter: radius * 2, area: Math.PI * radius ** 2, circumference: 2 * Math.PI * radius }
}

/** Preserve the authored direction from center to rim for every edit. */
export function setCircleMeasure(a: Vec2, b: Vec2, key: 'radius' | 'diameter' | 'area', value: number) {
  const length = key === 'area' ? Math.sqrt(positive(value) / Math.PI) : key === 'diameter' ? value / 2 : value
  return setLineMeasures(a, b, { length }, 'start')[1]
}

/** Bounded simple boundary check. Open, nonfinite, degenerate, self-touching
 * or over-budget (>512 vertices) boundaries intentionally omit area. */
export function boundaryMeasures(points: readonly Vec2[], closed: boolean) {
  const size = points.length
  const finite = points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))
  if (!finite || size < 2) return { length: null, area: null }
  let length = 0, valid = closed && size >= 3 && size <= 512
  for (let i = 0; i < size - (closed ? 0 : 1); i++) {
    const edge = lineMeasures(points[i], points[(i + 1) % size]).length
    if (edge < 1e-9) valid = false
    length += edge
  }
  if (!valid) return { length, area: null }
  try { assertSimpleRing(points); return { length, area: Math.abs(ringArea(points)) } }
  catch { return { length, area: null } }
}

/** Interior angles in degrees. A collapsed triangle has no area. */
export function triangleMeasures(a: Vec2, b: Vec2, c: Vec2) {
  const base = lineMeasures(a, b).length
  const { area, length } = boundaryMeasures([a, b, c], true)
  return { base, height: area === null ? null : 2 * area / base, area, perimeter: length,
    angles: [helperAngle(b, a, c), helperAngle(a, b, c), helperAngle(a, c, b)] }
}

/** Return the apex adjusted along the base normal, preserving its projection
 * and winding. Reject collapsed bases or ambiguous side of the base. */
export function setTriangleArea(a: Vec2, b: Vec2, c: Vec2, area: number): Vec2 {
  const { dx, dy, length } = lineMeasures(a, b)
  const signed = ringArea([a, b, c])
  if (!Number.isFinite(signed) || Math.abs(signed) < 1e-10 || length <= 1e-9) throw new Error('Choose a valid triangle first.')
  const factor = 2 * (Math.sign(signed) * positive(area) - signed) / (length * length)
  return { x: c.x - factor * dy, y: c.y + factor * dx }
}
