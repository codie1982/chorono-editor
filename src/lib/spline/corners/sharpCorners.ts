import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { SplinePathData } from '../../types/spline'
import { segmentControls } from './segmentGeometry'

/** Source-order interior anchors whose nonzero terminal control directions
 * turn by more than the historical relative cross-product threshold 1e-6.
 * Degenerate handles are skipped toward the next control; open endpoints and
 * tangent/reversing joins are excluded. Input is borrowed in local coordinates;
 * this query neither validates the complete graph nor changes any records. */
function* sharpCorners(data: SplinePathData) {
  const incoming = new Map(Object.values(data.segments).map(s => [s.toPointId, s]))
  const outgoing = new Map(Object.values(data.segments).map(s => [s.fromPointId, s]))
  for (const id of Object.keys(data.points)) {
    const a = incoming.get(id), b = outgoing.get(id)
    if (!a || !b) continue
    const ca = segmentControls(data, a.id), cb = segmentControls(data, b.id), point = data.points[id]
    const left = ca.slice(0, -1).reverse().find(p => Math.hypot(p.x - point.x, p.y - point.y) > 1e-8)
    const right = cb.slice(1).find(p => Math.hypot(p.x - point.x, p.y - point.y) > 1e-8)
    if (!left || !right) continue
    const ax = point.x - left.x, ay = point.y - left.y, bx = right.x - point.x, by = right.y - point.y
    const incomingLength = Math.hypot(ax, ay), outgoingLength = Math.hypot(bx, by)
    if (Math.abs(ax * by - ay * bx) > 1e-6 * incomingLength * outgoingLength) {
      yield { id, point, ax, ay, bx, by, incomingLength, outgoingLength }
    }
  }
}

/** Sharp interior IDs in source order, regardless of the anchor's point type. */
export function sharpSplineCornerIds(data: SplinePathData): string[] {
  return Array.from(sharpCorners(data), corner => corner.id)
}

/** Short-angle unit bisectors for unlocked Corner anchors with two non-collinear
 * adjacent directions. Compute in the supplied coordinate space; the viewport
 * supplies composition-space data so an affine parent cannot skew the marker. */
export function splineCornerDragDirections(data: SplinePathData): { id: string; point: Vec2; direction: Vec2 }[] {
  const result: { id: string; point: Vec2; direction: Vec2 }[] = []
  for (const { id, point, ax, ay, bx, by, incomingLength, outgoingLength } of Array.from(sharpCorners(data))) {
    if (point.type !== 'corner' || point.locked) continue
    const x = bx / outgoingLength - ax / incomingLength
    const y = by / outgoingLength - ay / incomingLength
    const length = Math.hypot(x, y)
    result.push({ id, point, direction: { x: x / length, y: y / length } })
  }
  return result
}
