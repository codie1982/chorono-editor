import polygonClipping, { type MultiPolygon, type Pair, type Polygon } from 'polygon-clipping'
import { ringArea } from '../../../geometry/planar/contours'
import type { UvPoint } from '../modelUvChannels'
import { signedUvDoubleArea, type UvLayoutTriangle } from '../validateUvLayout'

/** Closed rectangle in target pixels. Coordinates increase right and up. */
export type PackRect = readonly [left: number, bottom: number, right: number, top: number]
export type PackTurn = 0 | 1 | 2 | 3

export interface PackShape {
  readonly polygons: MultiPolygon
  readonly bounds: PackRect
  readonly area: number
}

/** Union real source UV triangles in target pixels, retaining internal voids.
 * Merge in a balanced order to avoid growing one contour per triangle. The
 * caller owns winding/collapse admission before asking for solid geometry. */
export function uvPackShape(triangles: readonly UvLayoutTriangle[], [width, height]: UvPoint): PackShape | undefined {
  let level: MultiPolygon[] = []
  for (const { uv } of triangles) {
    if (!signedUvDoubleArea(uv)) continue
    const ring = uv.map(([u, v]): Pair => [u * width, v * height])
    level.push([[[...ring, ring[0]]]])
  }
  while (level.length > 1) {
    const next: MultiPolygon[] = []
    for (let i = 0; i < level.length; i += 2) next.push(level[i + 1] ? polygonClipping.union(level[i], level[i + 1]) : level[i])
    level = next
  }
  return level[0]?.length ? measurePackShape(level[0]) : undefined
}

/** Area and axis-aligned bounds of canonical outer rings and holes. Input
 * rings repeat their closing vertex. Area uses a translated numeric origin. */
export function packPolygonArea(polygons: MultiPolygon): number {
  return polygons.reduce((total, polygon) => total + polygon.reduce((area, ring, i) =>
    area + (i === 0 ? 1 : -1) * Math.abs(ringArea(ring.slice(0, -1).map(([x, y]) => ({ x, y })))), 0), 0)
}

/** Build a shape from nonempty filled polygons in the solver's pixel space. */
function measurePackShape(polygons: MultiPolygon): PackShape {
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity
  for (const polygon of polygons) for (const [x, y] of polygon[0]) {
    left = Math.min(left, x); right = Math.max(right, x)
    bottom = Math.min(bottom, y); top = Math.max(top, y)
  }
  return { polygons, bounds: [left, bottom, right, top], area: packPolygonArea(polygons) }
}

/** Rectangular comparison footprint or protected rectangular region. */
export function packRectangle([l, b, r, t]: PackRect): PackShape {
  return { bounds: [l, b, r, t], area: (r - l) * (t - b), polygons: [[[[l, b], [r, b], [r, t], [l, t], [l, b]]]] }
}

/** Reserve the interiors of holes when nesting is disabled. The authored
 * island and its reported actual area are separate from this search mask. */
export function solidPackShape(shape: PackShape): PackShape {
  return shape.polygons.every(polygon => polygon.length === 1) ? shape : measurePackShape(shape.polygons.map(([outer]): Polygon => [outer]))
}

/** Exact quarter turn in physical pixels, preserving area and winding. */
export function rotatePackPoint([x, y]: UvPoint, turn: PackTurn): Pair {
  switch (turn) {
    case 0: return [x, y]
    case 1: return [-y, x]
    case 2: return [-x, -y]
    case 3: return [y, -x]
  }
}

/** Rotate about the origin so the same rigid transform can be applied to
 * source corner/pin coordinates after the search. */
export function rotatePackShape(shape: PackShape, turn: PackTurn): PackShape {
  return turn === 0 ? shape : measurePackShape(shape.polygons.map(polygon => polygon.map(ring => ring.map(p => rotatePackPoint(p, turn)))))
}

/** Translate a filled shape without recomputing geometry metrics. */
export function translatePackShape(shape: PackShape, dx: number, dy: number): PackShape {
  return { bounds: translatePackRect(shape.bounds, dx, dy), area: shape.area,
    polygons: shape.polygons.map(polygon => polygon.map(ring => ring.map(([x, y]) => [x + dx, y + dy]))) }
}

/** Cheap bounds for a candidate whose contour is still local. */
export function translatePackRect([l, b, r, t]: PackRect, x: number, y: number): PackRect {
  return [l + x, b + y, r + x, t + y]
}

/** The Euclidean distance between two closed bounds is a lower bound for
 * their enclosed shapes. Returns zero for touching/overlapping boxes. */
export function packBoundsDistance(a: PackRect, b: PackRect): number {
  return Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]))
}
