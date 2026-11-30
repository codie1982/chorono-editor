import polygonClipping from 'polygon-clipping'
import { closedSegmentsMeet } from '../../../geometry/planar/contours'
import { distToSegmentSq } from '../../../geometry/segmentDistance'
import type { UvPoint } from '../modelUvChannels'
import { packBoundsDistance, packPolygonArea, type PackRect, type PackShape } from './uvPackGeometry'

/** Numerical tolerance in target pixels. The raw UV validator independently
 * tests each edited triangle for interior overlap and expected winding. */
export const PACK_PIXEL_TOLERANCE = 1e-7

export interface PackFootprint {
  readonly id: string
  readonly shape: PackShape
}

export interface PackGap {
  readonly pixels: number
  readonly islands: readonly [string, string]
  readonly at: UvPoint
}

/** Signed minimum axis distance from a chart to its region boundary. The
 * boundary margin is independent from the Euclidean inter-island gap. */
export function packEdgeClearance([l, b, r, t]: PackRect, region: PackRect): number {
  return Math.min(l - region[0], b - region[1], region[2] - r, region[3] - t)
}

/** Check one finished candidate using its true contour geometry and pixel
 * clearance, with no raster input. Excluded/protected regions are immutable
 * obstacles. Fixed-to-fixed pairs are outside this edit's acceptance scope. */
export function validateUvPack(moving: readonly PackFootprint[], fixed: readonly PackFootprint[],
  region: PackRect, gap: number, border: number): { minimumGap?: PackGap; edgeClearance: number } {
  let edgeClearance = Infinity, minimumGap: PackGap | undefined
  for (let i = 0; i < moving.length; i++) {
    const a = moving[i]
    const margin = packEdgeClearance(a.shape.bounds, region)
    edgeClearance = Math.min(edgeClearance, margin)
    if (margin + PACK_PIXEL_TOLERANCE < border) throw new Error(`UV island ${a.id} violates the region border margin.`)
    for (const b of [...fixed, ...moving.slice(i + 1)]) {
      const lowerBound = packBoundsDistance(a.shape.bounds, b.shape.bounds)
      if (lowerBound > Math.max(gap, minimumGap?.pixels ?? Infinity)) continue
      const pair = packPairClearance(a.shape, b.shape)
      if (pair.overlap || pair.pixels + PACK_PIXEL_TOLERANCE < gap)
        throw new Error(`UV footprints ${a.id} and ${b.id} violate the ${gap} px gap.`)
      if (!minimumGap || pair.pixels < minimumGap.pixels) minimumGap = { pixels: pair.pixels, islands: [a.id, b.id], at: pair.at }
    }
  }
  return { minimumGap, edgeClearance }
}

/** Actual distance between filled polygon interiors. Positive intersection
 * area includes containment; otherwise the minimum is on a boundary edge.
 * Hole boundaries are included and touching produces exactly zero. */
export function packPairClearance(a: PackShape, b: PackShape): { overlap: boolean; pixels: number; at: UvPoint } {
  const [l, s, r, t] = a.bounds, [bl, bs, br, bt] = b.bounds
  if (l < br && r > bl && s < bt && t > bs) {
    const collision = polygonClipping.intersection(a.polygons, b.polygons)
    if (packPolygonArea(collision) > PACK_PIXEL_TOLERANCE ** 2)
      return { overlap: true, pixels: 0, at: collision[0][0][0] }
  }
  const first = a.polygons.flat(), second = b.polygons.flat()
  let distance = Infinity, at: UvPoint = first[0][0]
  // For disjoint segments the minimum lies at an endpoint on at least one
  // side. Visit each start once because rings are closed.
  for (const ring of first) for (let i = 1; i < ring.length; i++) {
    const [u, v] = [ring[i - 1], ring[i]]
    for (const against of second) for (let j = 1; j < against.length; j++) {
      const [x, y] = [against[j - 1], against[j]]
      if (closedSegmentsMeet({ x: u[0], y: u[1] }, { x: v[0], y: v[1] }, { x: x[0], y: x[1] }, { x: y[0], y: y[1] }))
        return { overlap: false, pixels: 0, at: packEdgeContact(u, v, x, y) }
      const uv = distToSegmentSq(...u, ...x, ...y), xy = distToSegmentSq(...x, ...u, ...v)
      if (uv.dSq < distance) { distance = uv.dSq; at = u }
      if (xy.dSq < distance) {
        distance = xy.dSq
        at = [u[0] + xy.t * (v[0] - u[0]), u[1] + xy.t * (v[1] - u[1])]
      }
    }
  }
  return { overlap: false, pixels: Math.sqrt(distance), at }
}

/** Locate a point on two edges already known to meet. Prefer an exact
 * endpoint for touching/collinear segments. Otherwise intersect their lines. */
function packEdgeContact(a: UvPoint, b: UvPoint, c: UvPoint, d: UvPoint): UvPoint {
  for (const point of [a, b]) if (distToSegmentSq(...point, ...c, ...d).dSq <= PACK_PIXEL_TOLERANCE ** 2) return point
  for (const point of [c, d]) if (distToSegmentSq(...point, ...a, ...b).dSq <= PACK_PIXEL_TOLERANCE ** 2) return point
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1]
  const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / (ux * vy - uy * vx)
  return [a[0] + t * ux, a[1] + t * uy]
}

/** Candidate gate using a cheap bounds certificate where possible. Return
 * true only when the exact comparison fits the requested gap. */
export function packPairFits(a: PackShape, b: PackShape, gap: number): boolean {
  if (packBoundsDistance(a.bounds, b.bounds) > gap) return true
  const result = packPairClearance(a, b)
  return !result.overlap && result.pixels + PACK_PIXEL_TOLERANCE >= gap
}
