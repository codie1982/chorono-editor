import type { UvPoint } from '../modelUvChannels'
import { SparseUvLeastSquares, type UvLinearRow, type UvSolveQuality } from './sparseLeastSquares'
import type { UvWeightedTarget } from './uvPinTargets'

interface UvConstrainedSolve {
  readonly fixed: ReadonlyMap<number, UvPoint>
  readonly soft: readonly UvWeightedTarget[]
  readonly metric: UvPoint
  readonly origin: UvPoint
  readonly quality?: UvSolveQuality
  readonly initial?: readonly UvPoint[]
  /** Permit an approximate global direction for a caller-owned line search. */
  readonly allowLimited?: boolean
  /** Target per geometry row, in the normalized square-texel coordinate system. */
  readonly rhs?: ArrayLike<number>
}

/** Eliminate fixed UV vertices from two-component geometry rows. Keep sparsity
 * and weights for repeated solves with the same exact/soft constraint layout.
 * Rows index interleaved (u,v) components. Data targets and warm iterates are
 * borrowed during the call. Returned coordinates are in UV units. */
export class ConstrainedUvSystem {
  private readonly variables: Int32Array
  private readonly fixedRows: readonly UvLinearRow[]
  private readonly freeCount: number
  private readonly solver: SparseUvLeastSquares

  constructor(private readonly count: number, geometry: readonly UvLinearRow[],
    fixed: ReadonlySet<number>, soft: readonly Pick<UvWeightedTarget, 'vertex' | 'weight'>[]) {
    const variables = new Int32Array(count * 2).fill(-1)
    let freeCount = 0
    for (let vertex = 0; vertex < count; vertex++) {
      if (!fixed.has(vertex)) for (let axis = 0; axis < 2; axis++) variables[2 * vertex + axis] = freeCount++
    }
    const fixedRows: UvLinearRow[] = []
    const rows = geometry.map(({ indices, weights }) => {
      const fixedIndices: number[] = [], fixedWeights: number[] = [], freeIndices: number[] = [], freeWeights: number[] = []
      indices.forEach((column, i) => {
        const weight = weights[i]
        if (!weight) return
        const variable = variables[column]
        if (variable < 0) {
          fixedIndices.push(column)
          fixedWeights.push(weight)
        } else {
          freeIndices.push(variable)
          freeWeights.push(weight)
        }
      })
      fixedRows.push({ indices: fixedIndices, weights: fixedWeights })
      return { indices: freeIndices, weights: freeWeights }
    })
    for (const { vertex, weight } of soft) {
      for (let axis = 0; axis < 2; axis++) {
        const variable = variables[2 * vertex + axis]
        rows.push(variable < 0 ? { indices: [], weights: [] } : { indices: [variable], weights: [Math.sqrt(weight)] })
      }
    }
    this.variables = variables
    this.fixedRows = fixedRows
    this.freeCount = freeCount
    this.solver = new SparseUvLeastSquares(rows, freeCount)
  }

  /** Solve one UV sample set. The fixed and weighted row ownership/order must
   * match preparation. Exact targets are returned with their original values. */
  solve({ fixed, soft, metric, origin, quality, initial, rhs, allowLimited }: UvConstrainedSolve) {
    const { variables } = this
    const known = new Float64Array(variables.length)
    for (const [vertex, point] of Array.from(fixed)) {
      for (let axis = 0; axis < 2; axis++) known[2 * vertex + axis] = (point[axis] - origin[axis]) * metric[axis]
    }
    const targets = this.fixedRows.map(({ indices, weights }, row) => {
      let target = rhs?.[row] ?? 0
      for (let i = 0; i < indices.length; i++) target -= known[indices[i]] * weights[i]
      return target
    })
    for (const { point, weight } of soft) {
      for (let axis = 0; axis < 2; axis++) targets.push((point[axis] - origin[axis]) * metric[axis] * Math.sqrt(weight))
    }
    const warm = initial && new Float64Array(this.freeCount)
    if (warm && initial) initial.forEach((point, vertex) => {
      for (let axis = 0; axis < 2; axis++) {
        const variable = variables[2 * vertex + axis]
        if (variable >= 0) warm[variable] = (point[axis] - origin[axis]) * metric[axis]
      }
    })
    const { values, iterations, converged } = this.solver.solve(targets, quality, warm, allowLimited)
    const points = Array.from({ length: this.count }, (_, id): UvPoint =>
      fixed.get(id) ?? [values[variables[2 * id]] / metric[0] + origin[0], values[variables[2 * id + 1]] / metric[1] + origin[1]])
    return { points, iterations, converged }
  }
}
