import { Matrix2D } from '../geometry/Matrix2D'
import type { PathDefinition } from '../geometry/PathCommand'
import { bezierLengthTable, parameterAtArcLength } from '../geometry/bezier/arcLength'
import { evaluateBezier } from '../geometry/bezier/curves'
import { intersectBezierCurves } from '../geometry/bezier/intersections'
import { circleTangencies, nearestHelperCurvePoint, pathTangencies } from '../geometry/guides/ViewportMeasurement'
import { distToSegmentSq } from '../geometry/segmentDistance'
import type { SnapRect, Vec2 } from './SnapCandidate'

export const geometryLabels = {
  endpoint: 'Endpoint', midpoint: 'Midpoint', center: 'Center', pivot: 'Pivot', corner: 'Bounding box', quadrant: 'Quadrant',
  nearest: 'Nearest', intersection: 'Intersection', tangent: 'Tangent', perpendicular: 'Perpendicular', parallel: 'Parallel',
  extension: 'Extension', apparent: 'Apparent intersection', normal: 'Normal', concentric: 'Concentric', bisector: 'Angle bisector',
  anchor: 'Anchor', handle: 'Bézier handle', percentage: 'Path length',
} as const
export type GeometryKind = keyof typeof geometryLabels
export interface GeometrySource {
  id: string
  helper?: boolean
  locked?: boolean
  bounds?: SnapRect
  pivot?: Vec2
  circle?: { center: Vec2; radius: number }
  /** Ordered in increasing arclength; independent paths require separate sources. */
  segments?: readonly (readonly Vec2[])[]
  closed?: boolean
}
export interface GeometryQuery {
  sources: readonly GeometrySource[]
  kinds: readonly GeometryKind[]
  origin?: Vec2
  fraction?: number
}
export interface GeometryHit { source: GeometrySource; point: Vec2; kind: GeometryKind; part: string; distance: number }

const epsilon = 1e-8
const identity = Matrix2D.identity()
const delta = (p: Vec2, q: Vec2) => ({ x: p.x - q.x, y: p.y - q.y })
const norm = (p: Vec2) => Math.hypot(p.x, p.y)
const along = (p: Vec2, d: Vec2, t: number) => ({ x: p.x + t * d.x, y: p.y + t * d.y })
const dot = (p: Vec2, q: Vec2) => p.x * q.x + p.y * q.y
const cross = (p: Vec2, q: Vec2) => p.x * q.y - p.y * q.x

/** Convert a world-space quadratic or cubic segment to the contact solver input. */
function pathOf([a, b, c, d]: readonly Vec2[]): PathDefinition {
  return { closed: false, commands: [{ type: 'M', x: a.x, y: a.y },
    d ? { type: 'C', x1: b.x, y1: b.y, x2: c.x, y2: c.y, x: d.x, y: d.y }
      : { type: 'Q', x1: b.x, y1: b.y, x: c.x, y: c.y }] }
}

/** Locate a distance fraction rather than a Bézier parameter. No result for
 * degenerate, invalid or over-budget data. Length error per segment ≤ .00125 px. */
export function pathFraction(segments: readonly (readonly Vec2[])[], fraction: number) {
  if (segments.length > 512 || !(fraction >= 0 && fraction <= 1)) return
  try {
    const tables = segments.map(points => bezierLengthTable(points))
    const total = tables.reduce((sum, table) => sum + table.length, 0)
    if (total <= epsilon) return
    let remaining = fraction * total
    for (let i = 0; i < tables.length; i++) {
      const table = tables[i]
      if (remaining <= table.length || i === tables.length - 1)
        return evaluateBezier(segments[i], parameterAtArcLength(table, remaining))
      remaining -= table.length
    }
  } catch { return }
}

/** Screen-independent two-axis relation queries. Input radius and all geometry
 * are in composition pixels. Finite and extended intersections never overlap.
 * Bézier contact roots inherit the bounded sampling limits of pathTangencies.
 * Pair checks are capped independently so a dense crossing cannot hide anchors.
 * Results contain IDs and coordinates only by reference; snapping never joins paths. */
export function geometryHits(query: GeometryQuery, pointer: Vec2, radius: number): GeometryHit[] {
  const { origin } = query, kinds = new Set(query.kinds), hits: GeometryHit[] = []
  const refs: { source: GeometrySource; points: readonly Vec2[]; index: number }[] = []
  const sources = [...query.sources].sort((a, b) => Number(!!a.helper) - Number(!!b.helper) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const add = (source: GeometrySource, kind: GeometryKind, point: Vec2 | undefined, part = '') => {
    if (!point || !kinds.has(kind)) return
    const distance = norm(delta(point, pointer))
    if (Number.isFinite(distance) && distance <= radius) hits.push({ source, point, kind, part, distance })
  }
  for (const source of sources) {
    const { bounds, pivot, circle, segments = [] } = source
    add(source, 'pivot', pivot)
    if (bounds) {
      const { x, y, width, height } = bounds
      if (!circle) add(source, 'center', { x: x + width / 2, y: y + height / 2 })
      for (const i of [0, 1]) for (const j of [0, 1]) add(source, 'corner', { x: x + i * width, y: y + j * height }, i + '-' + j)
    }
    if (circle && circle.radius > epsilon) {
      const { center, radius: r } = circle
      add(source, 'center', center)
      add(source, 'concentric', center)
      const axes = [[1, 0], [0, 1], [-1, 0], [0, -1]]
      axes.forEach(([x, y], i) => add(source, 'quadrant', along(center, { x, y }, r), String(i)))
      const curve = { kind: 'circle' as const, first: center, second: { x: center.x + r, y: center.y }, helperId: source.id, locked: false }
      add(source, 'nearest', nearestHelperCurvePoint(curve, pointer))
      if (origin) {
        circleTangencies(center, r, origin).forEach((p, i) => add(source, 'tangent', p, String(i)))
        const projected = nearestHelperCurvePoint(curve, origin)
        add(source, 'normal', projected)
        if (projected) add(source, 'normal', along(center, delta(center, projected), 1), 'far')
      }
    }
    if (kinds.has('percentage')) add(source, 'percentage', pathFraction(segments, query.fraction ?? .5))
    for (let i = 0; i < segments.length; i++) {
      const points = segments[i]
      const a = points[0], b = points.at(-1)!
      if (points.length < 2 || points.length > 4) continue
      const key = String(i)
      if (!i && !source.closed) add(source, 'endpoint', a, 'first')
      if (i === segments.length - 1 && !source.closed) add(source, 'endpoint', b, 'last')
      add(source, 'anchor', a, key)
      if (!source.closed && i === segments.length - 1) add(source, 'anchor', b, 'last')
      points.slice(1, -1).forEach((p, j) => add(source, 'handle', p, key + '-' + j))
      add(source, 'midpoint', evaluateBezier(points, .5), key)
      if (refs.length < 128) refs.push({ source, points, index: i })
      if (points.length > 2) {
        const path = pathOf(points)
        if (origin) for (const mode of ['tangent', 'normal'] as const) if (kinds.has(mode))
          pathTangencies(path, identity, origin, mode).forEach((p, j) => add(source, mode, p, key + '-' + j))
        if (kinds.has('nearest')) {
          const contacts = [a, b, ...pathTangencies(path, identity, pointer, 'normal')]
          add(source, 'nearest', contacts.reduce((p, q) => norm(delta(pointer, p)) < norm(delta(pointer, q)) ? p : q), key)
        }
        continue
      }
      const d = delta(b, a), lengthSq = dot(d, d)
      if (lengthSq < epsilon ** 2) continue
      const { t } = distToSegmentSq(pointer.x, pointer.y, a.x, a.y, b.x, b.y)
      add(source, 'nearest', along(a, d, t), key)
      const projected = dot(d, delta(pointer, a)) / lengthSq
      if (projected < 0 || projected > 1) add(source, 'extension', along(a, d, projected), key)
      if (origin) {
        const foot = dot(d, delta(origin, a)) / lengthSq
        if (foot >= 0 && foot <= 1) add(source, 'perpendicular', along(a, d, foot), key)
        add(source, 'parallel', along(origin, d, dot(d, delta(pointer, origin)) / lengthSq), key)
      }
    }
  }
  const budget = { remaining: 12000 }
  if (kinds.has('intersection') || kinds.has('apparent') || kinds.has('bisector')) {
    for (let i = 0; i < refs.length; i++) for (let j = i + 1; j < refs.length; j++) {
      const left = refs[i], right = refs[j]
      const key = left.index + '-' + right.source.id + '-' + right.index
      if (left.points.length > 2 || right.points.length > 2) {
        if (kinds.has('intersection') && budget.remaining > 0) {
          try {
            intersectBezierCurves(left.points, right.points, budget).forEach((hit, index) =>
              add(left.source, 'intersection', hit.point, key + '-' + index))
          } catch { /* A coincident pair cannot produce a unique crossing. */ }
        }
        continue
      }
      const [a, b] = left.points, [c, d] = right.points
      const u = delta(b, a), v = delta(d, c), det = cross(u, v)
      if (norm(u) <= epsilon || norm(v) <= epsilon || Math.abs(det) <= epsilon * norm(u) * norm(v)) continue
      const t = cross(delta(c, a), v) / det, s = cross(delta(c, a), u) / det
      const meet = along(a, u, t)
      add(left.source, t >= 0 && t <= 1 && s >= 0 && s <= 1 ? 'intersection' : 'apparent', meet, key)
      if (kinds.has('bisector')) {
        for (const sign of [-1, 1]) {
          const dir = along({ x: u.x / norm(u), y: u.y / norm(u) }, v, sign / norm(v))
          add(left.source, 'bisector', along(meet, dir, dot(delta(pointer, meet), dir) / dot(dir, dir)), key + sign)
        }
      }
    }
  }
  return hits.sort((a, b) => a.distance - b.distance || query.kinds.indexOf(a.kind) - query.kinds.indexOf(b.kind))
}
