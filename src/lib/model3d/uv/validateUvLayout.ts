import { findUvOverlapRowCandidates, indexUvOverlapRows } from './uvOverlapRows'
import { validUvPoint, type UvPoint, type UvWinding } from './modelUvChannels'

export interface UvLayoutTriangle {
  readonly faceId: string
  readonly uv: readonly [UvPoint, UvPoint, UvPoint]
  readonly orientation?: UvWinding
}

/** Trusted pair-level admission only. Ordinary geometry tools omit this. */
export type UvOverlapAllowance = (firstFace: string, secondFace: string) => boolean

/** Check signed area and global interior overlap in UV space. Shared edges
 * are allowed. Obstacles participate in overlap with edited faces only.
 * Callers may preserve a coherent mirrored chart by requiring negative area. */
export function validateUnwrappedUv(triangles: readonly UvLayoutTriangle[], obstacles: readonly UvLayoutTriangle[] = [], allowPair?: UvOverlapAllowance): void {
  for (const triangle of [...triangles, ...obstacles]) {
    if (!triangle.uv.every(validUvPoint)) throw new Error(`Face ${triangle.faceId} has a nonfinite or out-of-range UV.`)
  }
  for (const triangle of triangles) {
    if (!(signedUvDoubleArea(triangle.uv) * (triangle.orientation ?? 1) > minimumUvDoubleArea(triangle.uv)))
      throw new Error(`Face ${triangle.faceId} would flip or collapse in UV space.`)
  }
  visitUvOverlaps(triangles, obstacles, (a, b) => {
    throw new Error(`UV faces ${a.faceId} and ${b.faceId} would overlap.`)
  }, Infinity, allowPair)
}

/** Visit strict interior intersections in stable left-bound order. The pair
 * budget counts candidates with intersecting bounds; proven disjoint rows
 * spend no SAT work. Input UVs must be finite. */
export function visitUvOverlaps(triangles: readonly UvLayoutTriangle[], obstacles: readonly UvLayoutTriangle[],
  visit: (a: UvLayoutTriangle, b: UvLayoutTriangle) => void, pairBudget = Infinity, allowPair?: UvOverlapAllowance): boolean {
  const entries = [...triangles, ...obstacles].map((triangle, i) => {
    const [a, b, c] = triangle.uv
    return { triangle, active: i < triangles.length,
      area: signedUvDoubleArea(triangle.uv),
      left: Math.min(a[0], b[0], c[0]), right: Math.max(a[0], b[0], c[0]),
      bottom: Math.min(a[1], b[1], c[1]), top: Math.max(a[1], b[1], c[1]) }
  }).filter(entry => entry.area !== 0).sort((a, b) => a.left - b.left)
  const rows = indexUvOverlapRows(entries)
  const candidates: number[] = []
  let remaining = pairBudget
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i]
    if (rows) findUvOverlapRowCandidates(rows, entries, i, candidates)
    const count = rows ? candidates.length : entries.length - i - 1
    for (let k = 0; k < count; k++) {
      const b = entries[rows ? candidates[k] : i + 1 + k]
      if (b.left >= a.right) break
      if ((!a.active && !b.active) || a.bottom >= b.top || b.bottom >= a.top) continue
      if (remaining-- <= 0) return false
      if (allowPair?.(a.triangle.faceId, b.triangle.faceId)) continue
      if (uvTriangleInteriorsOverlap(a.triangle.uv, b.triangle.uv)) visit(a.triangle, b.triangle)
    }
  }
  return true
}

/** Reject collapsed UV triangles relative to their own axis-aligned span. */
export function minimumUvDoubleArea([a, b, c]: UvLayoutTriangle['uv']): number {
  return (Math.max(a[0], b[0], c[0]) - Math.min(a[0], b[0], c[0]))
    * (Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1])) * 1e-10
}

/** Signed double area in authored UV units. */
export function signedUvDoubleArea([a, b, c]: UvLayoutTriangle['uv']): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

/** Separate the closed convex triangles along their face normals. Small
 * interval gaps (1e-9 of the smaller triangle's span) count as boundary touch. */
export function uvTriangleInteriorsOverlap(a: UvLayoutTriangle['uv'], b: UvLayoutTriangle['uv']): boolean {
  for (const triangle of [a, b]) for (let i = 0; i < 3; i++) {
    const start = triangle[i], end = triangle[(i + 1) % 3]
    const nx = start[1] - end[1], ny = end[0] - start[0]
    const [sx, sy] = start
    const a0 = (a[0][0] - sx) * nx + (a[0][1] - sy) * ny
    const a1 = (a[1][0] - sx) * nx + (a[1][1] - sy) * ny
    const a2 = (a[2][0] - sx) * nx + (a[2][1] - sy) * ny
    const b0 = (b[0][0] - sx) * nx + (b[0][1] - sy) * ny
    const b1 = (b[1][0] - sx) * nx + (b[1][1] - sy) * ny
    const b2 = (b[2][0] - sx) * nx + (b[2][1] - sy) * ny
    const minA = Math.min(a0, a1, a2), maxA = Math.max(a0, a1, a2)
    const minB = Math.min(b0, b1, b2), maxB = Math.max(b0, b1, b2)
    const tolerance = Math.min(maxA - minA, maxB - minB) * 1e-9
    if (Math.min(maxA, maxB) - Math.max(minA, minB) <= tolerance) return false
  }
  return true
}
