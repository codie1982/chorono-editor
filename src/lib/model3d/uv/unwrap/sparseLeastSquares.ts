export interface UvLinearRow {
  readonly indices: readonly number[]
  readonly weights: readonly number[]
}

export type UvSolveQuality = 'interactive' | 'final'

/** Jacobi-preconditioned matrix-free conjugate gradients on AᵀA. One
 * immutable row pattern and diagonal are reused as the pin targets move.
 * Every solve owns its work vectors. Interactive iterates still require
 * geometric validation, and only the final solve requires full convergence. */
export class SparseUvLeastSquares {
  private readonly diagonal: Float64Array

  constructor(private readonly rows: readonly UvLinearRow[], private readonly count: number) {
    this.diagonal = new Float64Array(count)
    for (const { indices, weights } of rows) {
      for (let i = 0; i < indices.length; i++) this.diagonal[indices[i]] += weights[i] * weights[i]
    }
    if (this.diagonal.some(value => !(value > 1e-14) || !Number.isFinite(value)))
      throw new Error('The UV system has an unconstrained direction.')
  }

  /** Solve for the supplied right-hand side and optional last valid iterate.
   * The initial values are copied. Final solves require convergence unless
   * a caller explicitly permits a limited iterate as a search direction.
   * Interactive solves stop after at most 96 iterations. */
  solve(targets: ArrayLike<number>, quality: UvSolveQuality = 'final', initial?: Float64Array, allowLimited = false) {
    const { count, rows } = this
    const rhs = new Float64Array(count)
    rows.forEach(({ indices, weights }, row) => {
      for (let i = 0; i < indices.length; i++) rhs[indices[i]] += weights[i] * targets[row]
    })
    return this.solveNormal(rhs, quality, initial, allowLimited)
  }

  /** Solve AᵀA x = rhs for an already projected right-hand side. The
   * equation and initial iterate must match the prepared column count.
   * This also serves factored symmetric systems such as the ABF++ reduction. */
  solveNormal(rhs: Float64Array, quality: UvSolveQuality = 'final', initial?: Float64Array, allowLimited = false) {
    const { count, diagonal } = this
    const values = initial?.slice() ?? new Float64Array(count)
    if (!count) return { values, iterations: 0, converged: true }
    const residual = rhs.slice(), direction = new Float64Array(count), product = new Float64Array(count)
    if (initial) {
      this.multiply(initial, product)
      for (let i = 0; i < count; i++) residual[i] -= product[i]
    }
    const tolerance = Math.max(1e-28, dot(rhs, rhs) * (quality === 'interactive' ? 1e-10 : 1e-20))
    if (dot(residual, residual) <= tolerance) return { values, iterations: 0, converged: true }
    let normalized = 0
    for (let i = 0; i < count; i++) {
      direction[i] = residual[i] / diagonal[i]
      normalized += residual[i] * direction[i]
    }
    const budget = Math.min(quality === 'interactive' ? 96 : 4000, count * 4)
    for (let iteration = 1; iteration <= budget; iteration++) {
      this.multiply(direction, product)
      const denominator = dot(direction, product)
      if (!(denominator > 0) || !Number.isFinite(denominator) || !Number.isFinite(normalized))
        throw new Error('The UV system is numerically singular.')
      const step = normalized / denominator
      let nextNormalized = 0, norm = 0
      for (let i = 0; i < count; i++) {
        values[i] += step * direction[i]
        residual[i] -= step * product[i]
        norm += residual[i] * residual[i]
        nextNormalized += residual[i] * residual[i] / diagonal[i]
      }
      if (norm <= tolerance) return { values, iterations: iteration, converged: true }
      const ratio = nextNormalized / normalized
      for (let i = 0; i < count; i++) direction[i] = residual[i] / diagonal[i] + ratio * direction[i]
      normalized = nextNormalized
    }
    if (quality === 'interactive' || allowLimited) return { values, iterations: budget, converged: false }
    throw new Error('The UV system did not converge within its solve budget.')
  }

  /** Multiply by the normal operator without forming a dense matrix. */
  private multiply(direction: Float64Array, product: Float64Array) {
    product.fill(0)
    for (const { indices, weights } of this.rows) {
      let value = 0
      for (let i = 0; i < indices.length; i++) value += weights[i] * direction[indices[i]]
      for (let i = 0; i < indices.length; i++) product[indices[i]] += weights[i] * value
    }
  }
}

/** Scalar product of solver work vectors. */
function dot(a: Float64Array, b: Float64Array): number {
  let total = 0
  for (let i = 0; i < a.length; i++) total += a[i] * b[i]
  return total
}
