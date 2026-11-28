import type { Vec2 } from '../CoordinateSystem'

import { splitBezierControls, evaluateBezierControls } from './controlPolygon'

const interpolate = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** Exact private 2D control polygons; pixel/unit conventions remain caller-owned. */
export function splitBezier(points: readonly Vec2[], t: number): [Vec2[], Vec2[]] {
  return splitBezierControls(points, t, interpolate)
}

/** Evaluate the exact 2D polynomial without mutating controls. */
export function evaluateBezier(points: readonly Vec2[], t: number): Vec2 {
  return evaluateBezierControls(points, t, interpolate)
}

/** Exact same-degree subcurve over 0 <= from < to <= 1. Numerical arc-length
 * lookup is deliberately separate; subdivision never flattens the curve. */
export function trimBezier(points: readonly Vec2[], from: number, to: number): Vec2[] {
  const left = to === 1 ? [...points] : splitBezier(points, to)[0]
  return from === 0 ? left : splitBezier(left, from / to)[1]
}

/** Exact degree elevation of a finite line/quadratic/cubic control polygon to
 * cubic controls in the same coordinate space. Preserves P(t), including its
 * parameterization; returns private point records. Unsupported degrees refuse. */
export function elevateBezierToCubic(points: readonly Vec2[]): Vec2[] {
  if (points.length < 2 || points.length > 4 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new Error('Degree elevation needs finite line/quadratic/cubic controls.')
  const first = points[0], last = points.at(-1)!
  if (points.length === 4) return points.map(point => ({ ...point }))
  if (points.length === 2) return [{ ...first }, evaluateBezier(points, 1 / 3), evaluateBezier(points, 2 / 3), { ...last }]
  const control = points[1]
  return [{ ...first }, { x: first.x + (control.x - first.x) * 2 / 3, y: first.y + (control.y - first.y) * 2 / 3 },
    { x: last.x + (control.x - last.x) * 2 / 3, y: last.y + (control.y - last.y) * 2 / 3 }, { ...last }]
}
