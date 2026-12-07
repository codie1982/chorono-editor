import type { Matrix2D } from '../../geometry/Matrix2D'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { SplineContour, SplinePathData } from '../../types/spline'
import { moveSplinePoint } from '../edit/mutations'
import { connectSplineEndpoints } from './connect'

/** Group selected anchors by connected proximity in composition pixels. A
 * chain A–B–C forms one group when each neighboring pair is in range. This
 * bounded pair search does not mutate selection; group order follows it. */
export function splineWeldGroups(data: SplinePathData, ids: readonly string[], radiusPx: number, matrix: Matrix2D): string[][] {
  if (!Number.isFinite(radiusPx) || radiusPx < 0) throw new Error('Enter a nonnegative Weld radius.')
  const selected = Array.from(new Set(ids))
  if (selected.length > 2048) throw new Error('Select up to 2,048 points per Weld.')
  const positions = selected.map(id => matrix.applyToPoint(data.points[id]))
  const parents = selected.map((_, index) => index)
  const root = (index: number) => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]]
      index = parents[index]
    }
    return index
  }
  for (let i = 0; i < positions.length; i++) {
    for (let j = 0; j < i; j++) {
      if (Math.hypot(positions[i].x - positions[j].x, positions[i].y - positions[j].y) <= radiusPx) parents[root(i)] = root(j)
    }
  }
  const groups = new Map<number, string[]>()
  selected.forEach((id, index) => {
    const key = root(index)
    const group = groups.get(key) ?? []
    group.push(id)
    groups.set(key, group)
  })
  return Array.from(groups.values()).filter(group => group.length > 1)
}

/** Collapse a consecutive run to one existing point. Retained edges and
 * quadratic controls keep their IDs. Retained cubic tangent offsets move with
 * the run's boundary anchors, and a closed contour keeps at least three points. */
function collapseRun(data: SplinePathData, contour: SplineContour, run: ReadonlySet<string>, keep: string, point: Vec2): SplinePathData {
  if (contour.pointIds.length - run.size + 1 < (contour.closed ? 3 : 2)) throw new Error('Weld would leave too few points in a contour.')
  const points = { ...data.points }, segments = { ...data.segments }, handles = { ...data.handles }
  let inPoint = '', outPoint = ''
  const segmentIds = contour.segmentIds.filter(id => {
    const segment = segments[id], from = run.has(segment.fromPointId), to = run.has(segment.toPointId)
    if (from && to) { delete segments[id]; return false }
    if (from) { outPoint = segment.fromPointId; segments[id] = { ...segment, fromPointId: keep } }
    if (to) { inPoint = segment.toPointId; segments[id] = { ...segment, toPointId: keep } }
    return true
  })
  for (const handle of Object.values(data.handles)) {
    if (!run.has(handle.pointId)) continue
    if (handle.pointId !== (handle.kind === 'in' ? inPoint : outPoint)) { delete handles[handle.id]; continue }
    const owner = data.points[handle.pointId]
    handles[handle.id] = { ...handle, pointId: keep, x: point.x + handle.x - owner.x, y: point.y + handle.y - owner.y }
  }
  for (const id of Array.from(run)) if (id !== keep) delete points[id]
  points[keep] = { ...points[keep], ...point, type: inPoint && outPoint ? 'bezierCorner' : points[keep].type }
  // The first retained edge starts the new order, including a run crossing the seam.
  const pointIds = segmentIds.map(id => segments[id].fromPointId)
  if (!contour.closed) pointIds.push(segments[segmentIds.at(-1)!].toPointId)
  return { ...data, points, segments, handles, contours: { ...data.contours, [contour.id]: { ...contour, pointIds, segmentIds } } }
}

/** Merge one radius group at its centroid, or an explicit pair at the
 * first point (Target Weld). Normalized spline paths own points per contour;
 * when joining separate runs, only two open ends can meet at one point.
 * Multiple independent groups commit together with the owning command. */
export function weldSplinePointGroups(data: SplinePathData, groups: readonly string[][], target = false) {
  let result = data
  const pointIds: string[] = []
  for (const group of groups) {
    const selected = new Set(group), keep = group[0]
    const center = target ? { x: data.points[keep].x, y: data.points[keep].y }
      : group.reduce((sum, id) => ({ x: sum.x + data.points[id].x / group.length, y: sum.y + data.points[id].y / group.length }), { x: 0, y: 0 })
    const surviving: string[] = []
    for (const contour of Object.values(result.contours)) {
      let ids = contour.pointIds
      if (contour.closed) {
        const outside = ids.findIndex(id => !selected.has(id))
        if (outside < 0) throw new Error('Weld cannot collapse a whole closed contour.')
        if (outside > 0) ids = [...ids.slice(outside), ...ids.slice(0, outside)]
      }
      const runs: string[][] = []
      let run: string[] = []
      for (const id of ids) {
        if (selected.has(id)) {
          if (!run.length) runs.push(run)
          run.push(id)
        } else run = []
      }
      for (const points of runs) {
        const representative = points.includes(keep) ? keep : points[0]
        if (points.length > 1) result = collapseRun(result, result.contours[contour.id], new Set(points), representative, center)
        else result = moveSplinePoint(result, representative, center.x, center.y)
        surviving.push(representative)
      }
    }
    if (surviving.length > 2) throw new Error('This Weld group would create a branch. Select consecutive points or two open endpoints.')
    if (surviving.length === 2) {
      const other = surviving.find(id => id !== keep)!
      // The points have already arrived at their destination. The shared
      // endpoint command preserves contour direction/ownership and tangents.
      result = connectSplineEndpoints(result, keep, other, { weld: true, tolerancePx: 0 })
    }
    pointIds.push(keep)
  }
  return { data: result, pointIds }
}
