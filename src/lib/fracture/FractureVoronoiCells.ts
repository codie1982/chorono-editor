import type { FractureBounds2D, FracturePoint2D } from '@/lib/types/fracture'

/**
 * Intersect an axis-aligned rectangle with every Euclidean distance bisector
 * for one site. Bounds and sites share a finite Cartesian metric space.
 * Sites must be distinct, index must name a site, and the caller owns the
 * output vertices. Order follows the positive rectangle winding. No jitter
 * is needed for two-site or collinear configurations.
 */
export function boundedVoronoiHalfPlaneCell(
  bounds: FractureBounds2D, sites: readonly FracturePoint2D[], index: number,
): FracturePoint2D[] {
  let cell = [{ x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY }, { x: bounds.minX, y: bounds.maxY }]
  for (let peer = 0; peer < sites.length && cell.length > 0; peer++) {
    if (peer !== index) cell = clipVoronoiBisector(cell, sites[index], sites[peer])
  }
  return cell
}

/** Retain points no farther from one metric-space site than its neighbor.
 * Moving the dot test to the midpoint avoids subtracting squared positions.
 * Each intersection lives on the common boundary, without offset or jitter. */
function clipVoronoiBisector(polygon: readonly FracturePoint2D[], site: FracturePoint2D, peer: FracturePoint2D): FracturePoint2D[] {
  const nx = peer.x - site.x, ny = peer.y - site.y
  const mx = (site.x + peer.x) / 2, my = (site.y + peer.y) / 2
  const result: FracturePoint2D[] = []
  let previous = polygon[polygon.length - 1]
  let a = nx * (previous.x - mx) + ny * (previous.y - my)
  for (const next of polygon) {
    const b = nx * (next.x - mx) + ny * (next.y - my)
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const t = a / (a - b)
      result.push({ x: previous.x + (next.x - previous.x) * t, y: previous.y + (next.y - previous.y) * t })
    }
    if (b <= 0) result.push(next)
    previous = next
    a = b
  }
  return result
}
