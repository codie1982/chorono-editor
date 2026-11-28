import type { UvPoint } from '../modelUvChannels'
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
}

/** Own the reweighted local/global fit for symmetric Dirichlet SLIM.
 * Positions are borrowed authored UVs. Jacobians use square texels relative
 * to one chart scale. Sparse row weights and the eliminated system are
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
    const { fixed, soft, metric, origin, referenceScale } = this.options
    const rows: UvLinearRow[] = [], rhs: number[] = []
    this.triangles.forEach((triangle, index) => {
      const [a, b, c, d] = this.jacobian(triangle, points)
      const { weightU, weightV, cross, cos, sin } = slimProxy(a, b, c, d)
      const scale = referenceScale * Math.sqrt(triangle.doubleArea)
      const indices = this.triangleColumns[index]
      for (const [u, v] of [[weightU, cross], [cross, weightV]]) {
        rows.push({ indices, weights: triangle.dx.flatMap(gradient => [u * gradient, v * gradient]) },
          { indices, weights: triangle.dy.flatMap(gradient => [u * gradient, v * gradient]) })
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

  /** Limit the step before the first determinant zero on any triangle path. */
  stepLimit(points: readonly UvPoint[], proposal: readonly UvPoint[]): number {
    return this.triangles.reduce((limit, triangle) =>
      Math.min(limit, .8 * firstSlimCollapse(this.jacobian(triangle, points), this.jacobian(triangle, proposal))), 1)
  }

  /** Divide the area-weighted Jacobian by reference texel scale and area. */
  private jacobian(triangle: UvGradientTriangle, points: readonly UvPoint[]): UvJacobian {
    const { origin, metric, referenceScale } = this.options
    const [a, b, c, d] = uvJacobian(triangle, points, origin, metric, 1)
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

/** First positive determinant root along J(t) = start + t (end − start).
 * The stable quadratic formula also detects a double root between two
 * positive end determinants. Infinity means the path has no such root. */
export function firstSlimCollapse([a, b, c, d]: UvJacobian, end: UvJacobian): number {
  const da = end[0] - a, db = end[1] - b, dc = end[2] - c, dd = end[3] - d
  const quadratic = da * dd - db * dc
  const linear = a * dd + da * d - b * dc - db * c
  const constant = a * d - b * c
  if (quadratic === 0) return linear < 0 ? -constant / linear : Infinity
  const product = 4 * quadratic * constant
  const discriminant = linear ** 2 - product
  const roundoff = 8 * Number.EPSILON * (linear ** 2 + Math.abs(product))
  if (discriminant < -roundoff) return Infinity
  const root = Math.sqrt(Math.max(0, discriminant))
  const q = -.5 * (linear + (linear >= 0 ? root : -root))
  const first = q / quadratic, second = constant / q
  return Math.min(first > 0 ? first : Infinity, second > 0 ? second : Infinity)
}
