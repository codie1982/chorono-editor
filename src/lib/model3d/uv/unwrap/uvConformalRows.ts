import type { UvWinding } from '../modelUvChannels'
import type { UvLinearRow } from './sparseLeastSquares'
import type { UvTriangle } from './uvDiskCharts'

/** Build the area-weighted Cauchy–Riemann residuals on interleaved U/V
 * unknowns. A negative orientation reflects U in the equation, so a local
 * solve can preserve a deliberately mirrored chart. Metric and translation
 * are applied by the constrained system. */
export function uvConformalRows(triangle: { readonly indices: UvTriangle; readonly dx: readonly number[]; readonly dy: readonly number[] },
  orientation: UvWinding = 1): UvLinearRow[] {
  const { indices: vertices, dx, dy } = triangle
  const indices = vertices.flatMap(id => [2 * id, 2 * id + 1])
  return [
    { indices, weights: dx.flatMap((weight, i) => [weight * orientation, -dy[i]]) },
    { indices, weights: dy.flatMap((weight, i) => [weight * orientation, dx[i]]) },
  ]
}
