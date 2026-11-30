import type { Vec2 } from './CoordinateSystem'
import { closedSegmentsMeet } from './planar'

/** Squared distance and clamped parameter on a finite segment, in one shared
 * coordinate space. A zero-length segment is its endpoint. No mutation. */
export function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): { dSq: number; t: number } {
  const vx = bx - ax, vy = by - ay, length = vx * vx + vy * vy
  const t = Math.max(0, Math.min(1, length > 0 ? ((px - ax) * vx + (py - ay) * vy) / length : 0))
  const dx = px - ax - t * vx, dy = py - ay - t * vy
  return { dSq: dx * dx + dy * dy, t }
}
/**
 * Minimum squared distance between two closed finite 2D segments. Robust
 * intersection includes collinear touching; disjoint minima occur at an
 * endpoint projected onto the other segment. Degenerate segments are supported
 * by the existing projection helper. Inputs share coordinates/units, no mutation.
 */
export function segmentPairDistanceSq(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (closedSegmentsMeet(a, b, c, d)) return 0
  return Math.min(distToSegmentSq(a.x, a.y, c.x, c.y, d.x, d.y).dSq,
    distToSegmentSq(b.x, b.y, c.x, c.y, d.x, d.y).dSq,
    distToSegmentSq(c.x, c.y, a.x, a.y, b.x, b.y).dSq,
    distToSegmentSq(d.x, d.y, a.x, a.y, b.x, b.y).dSq)
}
