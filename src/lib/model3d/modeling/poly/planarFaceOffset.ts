import { Vector3 } from 'three'
import { planarOffsetJoin } from '../../../geometry/planar/offsetJoin'
import type { ModelVector } from '../../content/types'

/** Intersect neighbouring offset lines in the CCW face frame. Source points and
 * origin are local metres, normal is unit length, positive offset goes inward.
 * Rejects reversed edges and capped miters before publishing world-space data. */
export function planarFaceOffset(points: readonly ModelVector[], normal: ModelVector,
  distance: number, epsilon: number, label: string): Vector3[] {
  const origin = new Vector3(points[0].x, points[0].y, points[0].z)
  const first = new Vector3(points[1].x, points[1].y, points[1].z)
  const u = first.sub(origin).normalize(), v = new Vector3(normal.x, normal.y, normal.z).cross(u)
  const count = points.length
  const ring = points.map(p => { const d = new Vector3(p.x, p.y, p.z).sub(origin); return { x: d.dot(u), y: d.dot(v) } })
  const inner = ring.map((p, i) => {
    const prev = ring[(i + count - 1) % count], next = ring[(i + 1) % count]
    const a = Math.hypot(p.x - prev.x, p.y - prev.y), b = Math.hypot(next.x - p.x, next.y - p.y)
    const joined = planarOffsetJoin(p, { x: (p.x - prev.x) / a, y: (p.y - prev.y) / a },
      { x: (next.x - p.x) / b, y: (next.y - p.y) / b }, -distance, { join: 'miter', miterLimit: 8, tolerance: epsilon })
    if (joined.points.length !== 1 || Math.hypot(joined.points[0].x - p.x, joined.points[0].y - p.y) > Math.abs(distance) * 8)
      throw new Error(`${label} miter limit exceeded. Reduce the offset or simplify the corner.`)
    return joined.points[0]
  })
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count, dx = ring[j].x - ring[i].x, dy = ring[j].y - ring[i].y
    if ((inner[j].x - inner[i].x) * dx + (inner[j].y - inner[i].y) * dy <= epsilon * Math.hypot(dx, dy))
      throw new Error(`${label} collapses an edge or crosses the first contour split. Reduce the offset.`)
  }
  return inner.map(p => origin.clone().addScaledVector(u, p.x).addScaledVector(v, p.y))
}
