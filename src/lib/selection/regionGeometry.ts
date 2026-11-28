import type { SelectionRegion } from './selectionGesture'
import { pointInRect, pointInCircle, pointInPolygon, segmentsIntersect, type SelectionContainMode } from './canvasShapes'
import { distToSegmentSq } from '../geometry/segmentDistance'
type Point = { x: number; y: number }
/** Region membership in the caller's single coordinate space; boundaries use
 * the existing selection predicates. No source/region mutation. */
export function regionContains(region: SelectionRegion, point: Point): boolean {
  if (region.kind === 'box') return pointInRect(point, region)
  if (region.kind === 'lasso') return pointInPolygon(point, region.points)
  return pointInCircle(point, { x: region.cx, y: region.cy, r: region.r })
}
/** Exact polygon boundary for box/lasso; circle/paint callers use distance. */
export function regionPolygon(region: SelectionRegion): readonly Point[] {
  if (region.kind === 'lasso') return region.points
  if (region.kind !== 'box') return []
  return [{ x: region.x, y: region.y }, { x: region.x + region.w, y: region.y },
    { x: region.x + region.w, y: region.y + region.h }, { x: region.x, y: region.y + region.h }]
}

/** Coordinate-space independent polygon membership with a closed boundary
 * and a 1e-12 squared-distance tolerance for projected or authored points. */
export function closedPolygonContains(points: readonly Point[], point: Point): boolean {
  return points.length >= 3 && (pointInPolygon(point, points) || points.some((a, i) => {
    const b = points[(i + 1) % points.length]
    return distToSegmentSq(point.x, point.y, a.x, a.y, b.x, b.y).dSq <= 1e-12
  }))
}

/** Test a straight component in the region's coordinates. Concave lasso
 * containment checks the entire segment, including excursions between vertices. */
export function segmentInRegion(a: Point, b: Point, region: SelectionRegion, mode: SelectionContainMode, boundary = regionPolygon(region)): boolean {
  if (mode === 'inside' && region.kind !== 'paint') {
    if (region.kind === 'lasso') return closedPolygonContains(boundary, a) && closedPolygonContains(boundary, b) && edgeInsidePolygon(a, b, boundary)
    return regionContains(region, a) && regionContains(region, b)
  }
  if (regionContains(region, a) || regionContains(region, b)) return true
  if (region.kind === 'circle' || region.kind === 'paint') return distToSegmentSq(region.cx, region.cy, a.x, a.y, b.x, b.y).dSq <= region.r ** 2
  return boundary.length >= 3 && boundary.some((point, i) => segmentsIntersect(a, b, point, boundary[(i + 1) % boundary.length]))
}

/** Select a projected logical polygon in the same coordinate system as the
 * region. Touching includes regions wholly within a face, such as a small
 * circle in the middle of a large polygon. Paint uses touching semantics. */
export function polygonInRegion(points: readonly Point[], region: SelectionRegion, mode: SelectionContainMode): boolean {
  if (points.length < 3) return false
  const boundary = regionPolygon(region)
  if (mode === 'inside' && region.kind !== 'paint') {
    return points.every((point, i) => segmentInRegion(point, points[(i + 1) % points.length], region, mode, boundary))
  }
  if (points.some((point, i) => segmentInRegion(point, points[(i + 1) % points.length], region, mode, boundary))) return true
  if (region.kind === 'circle' || region.kind === 'paint') return closedPolygonContains(points, { x: region.cx, y: region.cy })
  return boundary.length >= 3 && boundary.some(point => closedPolygonContains(points, point))
}

/** Test each interval split by lasso crossings. Collinear spans use the same
 * boundary tolerance as point queries. */
function edgeInsidePolygon(a: Point, b: Point, polygon: readonly Point[]): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, cuts = [0, 1]
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length], ex = q.x - p.x, ey = q.y - p.y
    const denominator = dx * ey - dy * ex
    if (Math.abs(denominator) <= 1e-12) return
    const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / denominator
    const u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / denominator
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t)
  })
  cuts.sort((x, y) => x - y)
  return cuts.slice(1).every((end, i) => closedPolygonContains(polygon, { x: a.x + dx * (end + cuts[i]) / 2, y: a.y + dy * (end + cuts[i]) / 2 }))
}
