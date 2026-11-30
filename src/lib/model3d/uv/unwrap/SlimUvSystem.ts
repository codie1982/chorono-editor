import type { UvPoint, UvWinding } from '../modelUvChannels'
import { ConstrainedUvSystem } from './ConstrainedUvSystem'
import type { UvLinearRow } from './sparseLeastSquares'
import { uvPinEnergy, type UvWeightedTarget } from './uvPinTargets'
import { uvJacobian, type UvJacobian } from './uvTriangleGradient'
import type { UvGradientTriangle } from './UvLocalGlobalSystem'

interface SlimUvOptions {
  readonly fixed: ReadonlyMap<number, UvPoint>
  readonly soft: readonly UvWeightedTarget[]
  readonly metric: UvPoint
  readonly origin: UvPoint
  readonly referenceScale: number
  readonly orientation: UvWinding
}

/** Own the reweighted local/global fit for symmetric Dirichlet SLIM.
 * Positions are borrowed authored UVs. Jacobians use square texels relative
 * to one chart scale. A mirrored region reflects U during the fit, including
 * the coefficients of its authored U variables. Sparse row weights and the eliminated system are
 * rebuilt for each proxy while corner indices and reference geometry stay
 * fixed. Returned coordinates are detached and still need layout validation.
 * Rabinovich et al., ACM TOG 36(2), §§4, 6.1 and Eq. 32.
 * https://cims.nyu.edu/gcl/papers/SLIM2017.pdf */
export class SlimUvSystem {
  private readonly triangleColumns: readonly number[][]
  private readonly fixedVertices: ReadonlySet<number>

  constructor(private readonly triangles: readonly UvGradientTriangle[], private readonly options: SlimUvOptions) {
    this.triangleColumns = triangles.map(({ indices }) => indices.flatMap(id => [2 * id, 2 * id + 1]))
    this.fixedVertices = new Set(options.fixed.keys())
  }

  /** Assemble ||W(J − R)||² per triangle at the current map. Include a
   * small proximal term in square texels for the global solve only.
   * On an ill-conditioned chart the bounded CG iterate is a proposal;
   * the caller only accepts it after testing the true energy and winding. */
  propose(points: readonly UvPoint[]): readonly UvPoint[] {
    const { fixed, soft, metric, origin, referenceScale, orientation } = this.options
    const rows: UvLinearRow[] = [], rhs: number[] = []
    this.triangles.forEach((triangle, index) => {
      const [a, b, c, d] = this.jacobian(triangle, points)
      const { weightU, weightV, cross, cos, sin } = slimProxy(a, b, c, d)
      const scale = referenceScale * Math.sqrt(triangle.doubleArea)
      const indices = this.triangleColumns[index]
      for (const [u, v] of [[weightU, cross], [cross, weightV]]) {
        rows.push({ indices, weights: triangle.dx.flatMap(gradient => [orientation * u * gradient, v * gradient]) },
          { indices, weights: triangle.dy.flatMap(gradient => [orientation * u * gradient, v * gradient]) })
        rhs.push(scale * (u * cos + v * sin), scale * (v * cos - u * sin))
      }
    })
    const proximal = 1e-4
    points.forEach((point, vertex) => {
      if (this.fixedVertices.has(vertex)) return
      for (let axis = 0; axis < 2; axis++) {
        rows.push({ indices: [2 * vertex + axis], weights: [proximal] })
        rhs.push(proximal * (point[axis] - origin[axis]) * metric[axis])
      }
    })
    return new ConstrainedUvSystem(points.length, rows, this.fixedVertices, soft)
      .solve({ fixed, soft, metric, origin, initial: points, rhs, allowLimited: true }).points
  }

  /** Evaluate the true distortion with area weighting and soft pins. The
   * constant minimum is subtracted so rigid triangles report zero. Folded,
   * collapsed or nonfinite Jacobians have infinite distortion. */
  energy(points: readonly UvPoint[]): number {
    const { referenceScale, soft, metric } = this.options
    const distortion = this.triangles.reduce((sum, triangle) => {
      const [a, b, c, d] = this.jacobian(triangle, points)
      const det = a * d - b * c
      if (!(det > 0) || !Number.isFinite(det)) return Infinity
      // ||J||²(1 + det⁻²) − 4, factored into nonnegative terms near a rotation.
      const strain = ((a - d) ** 2 + (b + c) ** 2) * (1 + 1 / det ** 2) + 2 * (det - 1) ** 2 / det
      return sum + triangle.doubleArea * strain
    }, 0)
    return distortion * referenceScale ** 2 + uvPinEnergy(points, soft, metric)
  }

  /** Divide the area-weighted Jacobian by reference texel scale and area. */
  private jacobian(triangle: UvGradientTriangle, points: readonly UvPoint[]): UvJacobian {
    const { origin, metric, referenceScale, orientation } = this.options
    const [a, b, c, d] = uvJacobian(triangle, points, origin, metric, orientation)
    const scale = referenceScale * Math.sqrt(triangle.doubleArea)
    return [a / scale, b / scale, c / scale, d / scale]
  }
}

/** Fit the proper polar rotation and W = U diag(w) Uᵀ for a positive
 * normalized 2×2 Jacobian. For each singular value s, cancel (s−1) in
 * Eq. 32 to obtain w² = 1 + s⁻¹ + s⁻² + s⁻³, including the s=1 limit. */
function slimProxy(a: number, b: number, c: number, d: number) {
  const det = a * d - b * c
  const sum = Math.hypot(a + d, c - b)
  const high = (sum + Math.hypot(a - d, c + b)) / 2
  if (!(det > 0 && high > 0) || !Number.isFinite(det + high))
    throw new Error('SLIM requires positive finite triangle Jacobians.')
  const wHigh = slimWeight(high), wLow = slimWeight(det / high)
  const axisX = a * a + b * b - c * c - d * d, axisY = 2 * (a * c + b * d)
  const axisLength = Math.hypot(axisX, axisY)
  const mean = (wHigh + wLow) / 2, spread = (wHigh - wLow) / 2
  const diagonal = axisLength ? spread * axisX / axisLength : 0
  const cross = axisLength ? spread * axisY / axisLength : 0
  return { weightU: mean + diagonal, weightV: mean - diagonal, cross, cos: (a + d) / sum, sin: (c - b) / sum }
}

/** Finite positive proxy weight, with compression more heavily weighted. */
function slimWeight(singularValue: number): number {
  const inverse = 1 / singularValue
  return Math.sqrt(1 + inverse * (1 + inverse * (1 + inverse)))
}
