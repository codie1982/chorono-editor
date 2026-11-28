import polygonClipping from 'polygon-clipping'
import { type UvLayoutTriangle, type UvOverlapAllowance, visitUvOverlaps } from '../validateUvLayout'

export interface UvOverlapPair {
  readonly a: string
  readonly b: string
  readonly area: number
}

/** Report face pairs rather than triangle pairs. Areas are summed per pair,
 * including distinct fan triangles. Overlap area is pairwise, so a triply
 * covered patch contributes to three pairs. Budget bounds large stacked
 * layouts, and the caller displays incomplete scan status. */
export function measureUvOverlap(selected: readonly UvLayoutTriangle[], others: readonly UvLayoutTriangle[], allowPair?: UvOverlapAllowance) {
  const pairs = new Map<string, { a: string; b: string; area: number }>(), faceIds = new Set<string>()
  let truncated = false, hits = 0
  const complete = visitUvOverlaps(selected, others, (first, second) => {
    faceIds.add(first.faceId)
    faceIds.add(second.faceId)
    const [a, b] = first.faceId < second.faceId ? [first.faceId, second.faceId] : [second.faceId, first.faceId]
    const key = `${a}/${b}`
    // The scan can continue finding affected faces after the report pair limit.
    if (++hits > 4096) { truncated = true; return }
    const existing = pairs.get(key)
    if (existing) existing.area += triangleIntersectionArea(first, second)
    else pairs.set(key, { a, b, area: triangleIntersectionArea(first, second) })
  }, 250000, allowPair)
  return { pairs: Array.from(pairs.values()) as readonly UvOverlapPair[], faceIds: Array.from(faceIds), complete: complete && !truncated }
}

/** Compute exact polygon intersection area in UV units, using the same
 * clipping backend as mesh-grid intersections. The SAT scan excludes touch. */
function triangleIntersectionArea(a: UvLayoutTriangle, b: UvLayoutTriangle): number {
  const toRing = ({ uv }: UvLayoutTriangle) => [...uv, uv[0]].map(([u, v]): [number, number] => [u, v])
  const clipped = polygonClipping.intersection([toRing(a)], [toRing(b)])
  let area = 0
  for (const polygon of clipped) polygon.forEach((ring, index) => {
    const [ox, oy] = ring[0]
    let twice = 0
    for (let i = 1; i < ring.length; i++) {
      const [x, y] = ring[i - 1], [u, v] = ring[i]
      twice += (x - ox) * (v - oy) - (u - ox) * (y - oy)
    }
    area += (index === 0 ? 1 : -1) * Math.abs(twice) / 2
  })
  return area
}
