import type { SplinePathData } from '../../types/spline'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { evaluateBezier } from '../../geometry/bezier/curves'
import { segmentControls } from '../corners/segmentGeometry'
import { buildSplineData } from '../util/buildSplineData'
import { mergeSplineData } from '../factory/mergeSplineData'

/** Create 1–32 open links at even parameters between two selected edges.
 * Pair the endpoint directions that minimize total bridge length. Links are a
 * separate Object in the same spline, so the source curves and contour/point
 * ownership stay intact even when the edges belong to closed contours. */
export function connectSplineEdges(data: SplinePathData, edgeIds: readonly string[], count = 1) {
  if (edgeIds.length !== 2 || edgeIds[0] === edgeIds[1] || edgeIds.some(id => !data.segments[id]))
    throw new Error('Select two different edges to connect.')
  if (!Number.isInteger(count) || count < 1 || count > 32) throw new Error('Edge Connect needs 1–32 links.')
  const first = segmentControls(data, edgeIds[0]), second = segmentControls(data, edgeIds[1])
  const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y)
  const direct = distance(first[0], second[0]) + distance(first.at(-1)!, second.at(-1)!)
  const crossed = distance(first[0], second.at(-1)!) + distance(first.at(-1)!, second[0])
  const contours = Array.from({ length: count }, (_, index) => {
    const t = (index + 1) / (count + 1)
    const a = evaluateBezier(first, t), b = evaluateBezier(second, crossed < direct ? 1 - t : t)
    if (distance(a, b) <= 1e-9) throw new Error('Edge Connect would create a zero-length link.')
    return { closed: false, anchors: [{ ...a, type: 'corner' as const }, { ...b, type: 'corner' as const }] }
  })
  const links = buildSplineData({ name: 'Edge connections', kind: 'custom', source: 'edited', contours })
  return { data: mergeSplineData(data, links), edgeIds: Object.keys(links.segments) }
}
