import type { UvLayoutTriangle } from '../validateUvLayout'
import type { UvJacobian } from './uvTriangleGradient'

/** Bound a linear move before the first triangle collapse. Layouts have the
 * same triangle and corner order. Work with actual UV edges so near-equal
 * welded corner copies and mirrored layouts retain their own winding. */
export function uvLayoutStepLimit(before: readonly UvLayoutTriangle[], after: readonly UvLayoutTriangle[]): number {
  return before.reduce((limit, triangle, index) =>
    Math.min(limit, .8 * firstUvCollapse(uvEdgeMatrix(triangle.uv), uvEdgeMatrix(after[index].uv))), 1)
}

/** Read the triangle's two edges as columns without changing UV winding. */
function uvEdgeMatrix([a, b, c]: UvLayoutTriangle['uv']): UvJacobian {
  return [b[0] - a[0], c[0] - a[0], b[1] - a[1], c[1] - a[1]]
}

/** First positive determinant root along J(t) = start + t (end − start).
 * The stable quadratic formula also detects a double root between two
 * same-sign end determinants. Infinity means the path has no such root. */
export function firstUvCollapse([a, b, c, d]: UvJacobian, end: UvJacobian): number {
  const da = end[0] - a, db = end[1] - b, dc = end[2] - c, dd = end[3] - d
  const quadratic = da * dd - db * dc
  const linear = a * dd + da * d - b * dc - db * c
  const constant = a * d - b * c
  if (quadratic === 0) {
    const root = linear ? -constant / linear : Infinity
    return root > 0 ? root : Infinity
  }
  const product = 4 * quadratic * constant
  const discriminant = linear ** 2 - product
  const roundoff = 8 * Number.EPSILON * (linear ** 2 + Math.abs(product))
  if (discriminant < -roundoff) return Infinity
  const root = Math.sqrt(Math.max(0, discriminant))
  const q = -.5 * (linear + (linear >= 0 ? root : -root))
  const first = q / quadratic, second = constant / q
  return Math.min(first > 0 ? first : Infinity, second > 0 ? second : Infinity)
}
