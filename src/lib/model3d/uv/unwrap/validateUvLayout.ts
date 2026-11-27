import { validUvPoint, type UvPoint } from '../modelUvChannels'

export interface UvLayoutTriangle {
  readonly faceId: string
  readonly uv: readonly [UvPoint, UvPoint, UvPoint]
}

/** Validate signed triangle area and global overlap in UV space. Shared
 * boundaries have zero interior overlap and are valid. Reject invalid layouts
 * atomically before they are eligible for preview or Apply. */
export function validateUnwrappedUv(triangles: readonly UvLayoutTriangle[]): void {
  const entries = triangles.map(triangle => {
    const [a, b, c] = triangle.uv
    if (!triangle.uv.every(validUvPoint)) throw new Error(`Face ${triangle.faceId} has a nonfinite or out-of-range UV.`)
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const left = Math.min(a[0], b[0], c[0]), right = Math.max(a[0], b[0], c[0])
    const bottom = Math.min(a[1], b[1], c[1]), top = Math.max(a[1], b[1], c[1])
    if (!(area > (right - left) * (top - bottom) * 1e-10))
      throw new Error(`Face ${triangle.faceId} would flip or collapse in UV space.`)
    return { triangle, left, right, bottom, top }
  }).sort((a, b) => a.left - b.left)
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i]
    for (let j = i + 1; j < entries.length && entries[j].left < a.right; j++) {
      const b = entries[j]
      if (a.bottom >= b.top || b.bottom >= a.top) continue
      if (triangleInteriorsOverlap(a.triangle.uv, b.triangle.uv))
        throw new Error(`UV faces ${a.triangle.faceId} and ${b.triangle.faceId} would overlap.`)
    }
  }
}

/** Separate the closed convex triangles along their face normals. Small
 * interval gaps (1e-9 of the smaller triangle's span) count as boundary touch. */
function triangleInteriorsOverlap(a: UvLayoutTriangle['uv'], b: UvLayoutTriangle['uv']): boolean {
  for (const triangle of [a, b]) for (let i = 0; i < 3; i++) {
    const start = triangle[i], end = triangle[(i + 1) % 3]
    const nx = start[1] - end[1], ny = end[0] - start[0]
    const projectedA = a.map(point => (point[0] - start[0]) * nx + (point[1] - start[1]) * ny)
    const projectedB = b.map(point => (point[0] - start[0]) * nx + (point[1] - start[1]) * ny)
    const minA = Math.min(...projectedA), maxA = Math.max(...projectedA)
    const minB = Math.min(...projectedB), maxB = Math.max(...projectedB)
    const tolerance = Math.min(maxA - minA, maxB - minB) * 1e-9
    if (Math.min(maxA, maxB) - Math.max(minA, minB) <= tolerance) return false
  }
  return true
}
