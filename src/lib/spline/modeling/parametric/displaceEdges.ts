import type { SplinePathData } from '../../../types/spline'
import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import { assertSplineLocks, markEditedSubShapes } from '../../topology'
import { createSplineIdAllocator } from '../../util/uid'
import { validateSplineObjectEdit } from '../../edit/objectSelection'
import { SplineArcSampler } from './SplineArcSampler'

/** Stable noise salt for an individual contour or edge. Reselection or
 * iteration order cannot change an unrelated element's pattern. */
export function splineDisplacementSeed(id: string, seed: number): number {
  return (parseInt(hashCanonicalRecords('spline-displacement-v1', [id]).slice(0, 8), 16) ^ seed) >>> 0
}

/** Replace only explicitly selected source edges with bounded local-pixel
 * polylines. Endpoints remain identical, as do all unselected curve controls.
 * The supplied offset is sampled on the original curve in arc coordinates.
 * Every replacement has its own IDs and the normal parameter is measured
 * before displacement. Reject dangling targets, locks and invalid boundaries. */
export function displaceSplineEdges(data: SplinePathData, ids: readonly string[], spacing: number, seed: number,
  label: string, offsetAt: (distance: number, index: number, salt: number) => number): SplinePathData {
  const targets = new Set(ids)
  if (!targets.size || ids.some(id => !Object.hasOwn(data.segments, id))) throw new Error('Choose existing edges from this modifier’s input.')
  const used = createSplineIdAllocator([...(Object.keys(data.points)), ...Object.keys(data.segments), ...Object.keys(data.handles),
    ...Object.keys(data.contours), ...Object.keys(data.subShapes)])
  const next = { ...data, points: { ...data.points }, segments: { ...data.segments }, contours: { ...data.contours } }
  const budget = { vertices: Object.keys(data.points).length, lengthSamples: 0 }
  const changedContours = new Set<string>()
  for (const contour of Object.values(data.contours)) {
    if (!contour.segmentIds.some(id => targets.has(id))) continue
    changedContours.add(contour.id)
    const sampler = new SplineArcSampler(data, contour.id, .25, budget)
    const pointIds: string[] = [], segmentIds: string[] = []
    contour.segmentIds.forEach((id, edgeIndex) => {
      const edge = data.segments[id]
      pointIds.push(edge.fromPointId)
      if (!targets.has(id)) { segmentIds.push(id); return }
      const start = sampler.anchors[edgeIndex].distance
      const end = sampler.anchors[edgeIndex + 1]?.distance ?? sampler.length
      const count = Math.max(2, Math.ceil((end - start) / spacing)), salt = splineDisplacementSeed(id, seed)
      budget.vertices += count - 1
      if (budget.vertices > 8192) throw new Error(`${label} vertex budget exceeded. Increase the spacing.`)
      delete next.segments[id]
      let from = edge.fromPointId
      for (let index = 1; index <= count; index++) {
        const to = index === count ? edge.toPointId : used('pt')
        if (index < count) {
          const local = (end - start) * index / count
          const point = sampler.pointAt(start + local), normal = sampler.normalAt(start + local), offset = offsetAt(local, index, salt)
          next.points[to] = { id: to, x: point.x + normal.x * offset, y: point.y + normal.y * offset, type: 'corner' }
          pointIds.push(to)
        }
        const segmentId = used('seg')
        next.segments[segmentId] = { id: segmentId, fromPointId: from, toPointId: to, type: 'line' }
        segmentIds.push(segmentId)
        from = to
      }
    })
    if (!contour.closed) pointIds.push(contour.pointIds.at(-1)!)
    next.contours[contour.id] = { ...contour, pointIds, segmentIds }
  }
  assertSplineLocks(data, next)
  const owners = Object.values(data.subShapes).filter(object => object.contourIds.some(id => changedContours.has(id)))
  const result = markEditedSubShapes(data, next)
  validateSplineObjectEdit(data, result, owners.map(object => object.id), label)
  return result
}
