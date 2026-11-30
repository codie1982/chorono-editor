import { SparseUvLeastSquares, type UvLinearRow } from './sparseLeastSquares'
import type { UvDiskChart } from './uvDiskCharts'
import { uvTriangleGradient } from './uvTriangleGradient'

const FULL_TURN = 2 * Math.PI
const MIN_ANGLE = 1e-6
const CONSTRAINT_TOLERANCE = 1e-8
const STEP_TOLERANCE = 1e-7
const MAX_STEPS = 48
const TRIANGLE_PAIRS = [[0, 1], [1, 2], [2, 0]] as const

/** Direct ABF++ angle optimization for one orientable disk. Work in radians
 * with the mesh's original angles as relative-error targets. Enforce triangle
 * sums, interior angle sums and sine-law length closure. The triangle sums
 * are eliminated before solving the two interior equations per vertex.
 * Uses the log of the sine ratios to avoid products around high-valence fans.
 * Inputs are borrowed; the returned angles are detached, in triangle order.
 * Degenerate triangles and non-convergent solves fail before UV publication.
 * Sheffer et al., ACM TOG 24(2), §§2–3.
 * https://www.cs.ubc.ca/~sheffa/papers/abf_plus_plus.pdf */
export function solveAbfAngles(chart: UvDiskChart) {
  const original = new Float64Array(chart.triangles.length * 3)
  chart.triangles.forEach(({ corners: [a, b, c], faceId }, index) => {
    const { dx, dy } = uvTriangleGradient(a.position, b.position, c.position, faceId)
    const angleA = Math.atan2(dx[1], -dy[1])
    const angleB = Math.atan2(dx[1], -dy[0])
    original.set([angleA, angleB, Math.PI - angleA - angleB], 3 * index)
  })
  if (original.some(angle => !(angle > MIN_ANGLE && angle < Math.PI - MIN_ANGLE)))
    throw new Error('ABF++ requires non-degenerate triangle angles.')

  const boundary = new Set(chart.boundary)
  const vertexRows = new Int32Array(chart.vertices.length).fill(-1)
  let count = 0
  chart.vertices.forEach((_, id) => { if (!boundary.has(id)) { vertexRows[id] = count; count += 2 } })
  if (!count) return { angles: original, iterations: 0 }

  const weights = original.map(angle => angle * angle)
  let penalty = 1
  let angles = original
  for (let iteration = 0; iteration <= MAX_STEPS; iteration++) {
    const residual = new Float64Array(count)
    const columns = angleConstraints(chart, vertexRows, angles, residual)
    const rhs = residual.slice()
    const step = original.map((beta, i) => beta - angles[i])
    columns.forEach(({ indices, weights }, angle) => {
      for (let j = 0; j < indices.length; j++) rhs[indices[j]] += weights[j] * step[angle]
    })
    const factors = reducedAngleFactors(columns, weights)
    const { values: multipliers } = new SparseUvLeastSquares(factors, count).solveNormal(rhs)
    penalty = Math.max(penalty, 1 + infinityNorm(multipliers))
    columns.forEach(({ indices, weights: column }, angle) => {
      let component = 0
      for (let j = 0; j < indices.length; j++) component += column[j] * multipliers[indices[j]]
      step[angle] -= weights[angle] * component
    })
    for (let i = 0; i < step.length; i += 3) {
      const total = step[i] + step[i + 1] + step[i + 2]
      const sum = weights[i] + weights[i + 1] + weights[i + 2]
      step[i] -= weights[i] * total / sum
      step[i + 1] -= weights[i + 1] * total / sum
      step[i + 2] = -step[i] - step[i + 1]
    }
    if (infinityNorm(residual) <= CONSTRAINT_TOLERANCE && infinityNorm(step) <= STEP_TOLERANCE)
      return { angles, iterations: iteration }
    if (iteration === MAX_STEPS) break

    const currentMerit = abfMerit(angles, original, weights, residual, penalty)
    let accepted = false
    const trialResidual = new Float64Array(count)
    for (let scale = 1; scale >= 1 / 1048576; scale *= .5) {
      const trial = angles.map((angle, i) => angle + scale * step[i])
      if (trial.some(angle => !(angle > MIN_ANGLE && angle < Math.PI - MIN_ANGLE))) continue
      angleConstraints(chart, vertexRows, trial, trialResidual, false)
      if (abfMerit(trial, original, weights, trialResidual, penalty) < currentMerit) {
        angles = trial
        accepted = true
        break
      }
    }
    if (!accepted) break
  }
  throw new Error('ABF++ did not converge for this chart. Try adding a seam.')
}

/** Fill the two residuals per interior vertex and the sparse Jacobian
 * column per corner. Length closure is Σ log(sin next) − log(sin previous),
 * whose derivatives are signed cotangents. Empty columns are valid at a
 * boundary triangle. Trial steps only request the residuals. */
function angleConstraints(chart: UvDiskChart, vertexRows: Int32Array, angles: Float64Array,
  residual: Float64Array, derivatives = true): UvLinearRow[] {
  residual.fill(0)
  for (let i = 0; i < residual.length; i += 2) residual[i] = -FULL_TURN
  const columns: { indices: number[]; weights: number[] }[] = derivatives
    ? Array.from({ length: angles.length }, () => ({ indices: [], weights: [] })) : []
  chart.triangles.forEach(({ indices }, triangle) => {
    const first = triangle * 3
    indices.forEach((vertex, corner) => {
      const row = vertexRows[vertex]
      if (row < 0) return
      const i = first + corner, next = first + (corner + 1) % 3, previous = first + (corner + 2) % 3
      residual[row] += angles[i]
      residual[row + 1] += Math.log(Math.sin(angles[next])) - Math.log(Math.sin(angles[previous]))
      if (derivatives) {
        columns[i].indices.push(row); columns[i].weights.push(1)
        columns[next].indices.push(row + 1); columns[next].weights.push(1 / Math.tan(angles[next]))
        columns[previous].indices.push(row + 1); columns[previous].weights.push(-1 / Math.tan(angles[previous]))
      }
    })
  })
  return columns
}

/** Factor the reduced Schur operator J P Jᵀ. For a triangle with inverse
 * Hessian diagonal w, P = diag(w) − w wᵀ / Σw projects out its sum row.
 * The three weighted differences between Jacobian columns factor P without
 * assembling a mesh-sized dense matrix. */
function reducedAngleFactors(columns: readonly UvLinearRow[], diagonal: Float64Array): UvLinearRow[] {
  const factors: UvLinearRow[] = []
  for (let triangle = 0; triangle < columns.length; triangle += 3) {
    const sum = diagonal[triangle] + diagonal[triangle + 1] + diagonal[triangle + 2]
    for (const [a, b] of TRIANGLE_PAIRS) {
      const first = triangle + a, second = triangle + b
      const scale = Math.sqrt(diagonal[first] * diagonal[second] / sum)
      const factor = new Map<number, number>()
      const left = columns[first], right = columns[second]
      left.indices.forEach((id, i) => factor.set(id, left.weights[i] * scale))
      right.indices.forEach((id, i) => factor.set(id, (factor.get(id) ?? 0) - right.weights[i] * scale))
      if (factor.size) factors.push({ indices: Array.from(factor.keys()), weights: Array.from(factor.values()) })
    }
  }
  return factors
}

/** Relative angular error plus the exact L1 constraint penalty used to
 * reject unstable steps close to the valid angle interval boundary. */
function abfMerit(angles: Float64Array, original: Float64Array, weights: Float64Array, residual: Float64Array, penalty: number): number {
  let merit = 0
  for (let i = 0; i < angles.length; i++) merit += (angles[i] - original[i]) ** 2 / (2 * weights[i])
  return merit + penalty * residual.reduce((sum, value) => sum + Math.abs(value), 0)
}

/** Maximum absolute component, without spreading a mesh-sized buffer. */
function infinityNorm(values: Float64Array): number {
  return values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0)
}
