export interface UvLinearRow {
  readonly indices: readonly number[]
  readonly weights: readonly number[]
  readonly target: number
}

/** Solve a sparse least-squares system through matrix-free, Jacobi-
 * preconditioned conjugate gradients on AᵀA. Workspace is O(n) besides
 * the rows. The residual tolerance is relative to Aᵀb. Failures do not
 * return partial iterates as valid UVs. */
export function solveSparseUvRows(rows: readonly UvLinearRow[], count: number): { values: Float64Array; iterations: number } {
  const values = new Float64Array(count)
  if (!count) return { values, iterations: 0 }
  const diagonal = new Float64Array(count), rhs = new Float64Array(count)
  for (const { indices, weights, target } of rows) {
    for (let i = 0; i < indices.length; i++) {
      diagonal[indices[i]] += weights[i] * weights[i]
      rhs[indices[i]] += weights[i] * target
    }
  }
  if (diagonal.some(value => !(value > 1e-14) || !Number.isFinite(value)))
    throw new Error('The UV system has an unconstrained direction.')
  const residual = rhs.slice(), direction = new Float64Array(count), product = new Float64Array(count)
  const tolerance = Math.max(1e-28, dot(rhs, rhs) * 1e-20)
  if (dot(residual, residual) <= tolerance) return { values, iterations: 0 }
  let normalized = 0
  for (let i = 0; i < count; i++) {
    direction[i] = residual[i] / diagonal[i]
    normalized += residual[i] * direction[i]
  }
  const budget = Math.min(4000, count * 4)
  for (let iteration = 1; iteration <= budget; iteration++) {
    product.fill(0)
    for (const { indices, weights } of rows) {
      let value = 0
      for (let i = 0; i < indices.length; i++) value += weights[i] * direction[indices[i]]
      for (let i = 0; i < indices.length; i++) product[indices[i]] += weights[i] * value
    }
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
    if (norm <= tolerance) return { values, iterations: iteration }
    const ratio = nextNormalized / normalized
    for (let i = 0; i < count; i++) direction[i] = residual[i] / diagonal[i] + ratio * direction[i]
    normalized = nextNormalized
  }
  throw new Error('LSCM did not converge within its solve budget.')
}

/** Scalar product of solver work vectors. */
function dot(a: Float64Array, b: Float64Array): number {
  let total = 0
  for (let i = 0; i < a.length; i++) total += a[i] * b[i]
  return total
}
