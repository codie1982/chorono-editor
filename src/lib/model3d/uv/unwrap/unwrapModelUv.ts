import { validUvPin, type UvPin, type UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { extractUvDiskCharts, type UvDiskChart } from './uvDiskCharts'
import { PreparedLscmChart } from './solveLscm'
import type { UvSolveQuality } from './sparseLeastSquares'
import { validateUnwrappedUv, type UvLayoutTriangle } from './validateUvLayout'

export interface UvUnwrapScope {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly autoCut: boolean
  readonly aspect?: readonly [width: number, height: number]
}

export interface UvUnwrapRequest extends UvUnwrapScope {
  readonly pins: Readonly<Record<string, UvPin>>
}

export interface UvUnwrapResult {
  readonly corners: Readonly<Record<string, UvPoint>>
  readonly cuts: readonly string[]
  readonly chartCount: number
  readonly iterations: number
  readonly converged: boolean
}

/** Compute a detached final LSCM result for the selected rest mesh. */
export function unwrapModelUv(request: UvUnwrapRequest): UvUnwrapResult {
  return new PreparedUvUnwrap(request).solve(request.pins, 'final')
}

/** Own reusable charts and the last valid solution for one source snapshot.
 * Layout of free charts uses a unit-tile grid. Pinned charts retain their
 * coordinates. Invalid proposals never replace the warm start. */
export class PreparedUvUnwrap {
  private readonly charts: readonly { chart: UvDiskChart; solver: PreparedLscmChart }[]
  private readonly cuts: readonly string[]
  private readonly metric: UvPoint
  private warm?: readonly (readonly UvPoint[])[]

  constructor({ topology, faceIds, autoCut, aspect }: UvUnwrapScope) {
    const [width, height] = aspect ?? [1, 1]
    if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0))
      throw new Error('Texture width and height must be positive.')
    const shortest = Math.min(width, height)
    this.metric = [width / shortest, height / shortest]
    const { charts, cuts } = extractUvDiskCharts(topology, faceIds, autoCut)
    this.cuts = cuts
    this.charts = charts.map(chart => ({ chart, solver: new PreparedLscmChart(chart) }))
  }

  /** Solve with square-texel weights and validate global positive area and
   * overlap. Publish only detached UV samples from the proposed targets. */
  solve(pins: Readonly<Record<string, UvPin>>, quality: UvSolveQuality): UvUnwrapResult {
    if (Object.values(pins).some(pin => !validUvPin(pin))) throw new Error('Invalid UV pins.')
    const solutions = this.charts.map(({ chart, solver }, i) =>
      ({ chart, ...solver.solve(pins, this.metric, quality, this.warm?.[i]) }))
    const free = solutions.filter(solution => !solution.pinned)
    const columns = Math.ceil(Math.sqrt(free.length)), rows = Math.ceil(free.length / columns)
    const corners: Record<string, UvPoint> = {}, triangles: UvLayoutTriangle[] = []
    let cell = 0, iterations = 0
    for (const solution of solutions) {
      const { chart, points, pinned } = solution
      const placed = pinned ? points : fitChart(points, cell++, columns, rows)
      chart.vertices.forEach((refs, i) => { for (const corner of refs) corners[corner.id] = placed[i] })
      for (const { indices: [a, b, c], faceId } of chart.triangles)
        triangles.push({ faceId, uv: [placed[a], placed[b], placed[c]] })
      iterations += solution.iterations
    }
    validateUnwrappedUv(triangles)
    this.warm = solutions.map(solution => solution.points)
    return { corners, cuts: this.cuts, chartCount: this.charts.length, iterations,
      converged: solutions.every(solution => solution.converged) }
  }
}

/** Fit a free chart to an inset grid cell with one uniform UV scale. */
function fitChart(points: readonly UvPoint[], index: number, columns: number, rows: number): UvPoint[] {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity
  for (const [u, v] of points) {
    left = Math.min(left, u); right = Math.max(right, u)
    bottom = Math.min(bottom, v); top = Math.max(top, v)
  }
  const centerU = (index % columns + .5) / columns
  const centerV = (Math.floor(index / columns) + .5) / rows
  const scale = .92 / Math.max((right - left) * columns, (top - bottom) * rows)
  const midU = (left + right) / 2, midV = (bottom + top) / 2
  return points.map(([u, v]) => [centerU + (u - midU) * scale, centerV + (v - midV) * scale])
}
