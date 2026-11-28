import { validUvPin, type UvPin, type UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { extractUvDiskCharts, uvChartLayout, type UvDiskChart } from './uvDiskCharts'
import { PreparedLscmChart } from './solveLscm'
import { solveConvexUv } from './solveConvexUv'
import { solveAbfAngles } from './solveAbfAngles'
import { refineUvDisk } from './refineUvDisk'
import { squareUvMetric } from '../squareUvMetric'
import type { UvSolveQuality } from './sparseLeastSquares'
import { validateUnwrappedUv, type UvLayoutTriangle } from '../validateUvLayout'

export type UvUnwrapMethod = 'automatic' | 'lscm' | 'abf++' | 'arap' | 'slim' | 'convex'
type ChartMethod = Exclude<UvUnwrapMethod, 'automatic'>
interface ChartSolution {
  readonly chart: UvDiskChart
  readonly method: ChartMethod
  readonly points: readonly UvPoint[]
  readonly pinned: boolean
  readonly iterations: number
  readonly converged: boolean
}

export interface UvUnwrapScope {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly autoCut: boolean
  readonly aspect?: readonly [width: number, height: number]
}

export interface UvUnwrapRequest extends UvUnwrapScope {
  readonly pins: Readonly<Record<string, UvPin>>
  readonly method?: UvUnwrapMethod
}

export interface UvUnwrapResult {
  readonly corners: Readonly<Record<string, UvPoint>>
  readonly cuts: readonly string[]
  readonly chartCount: number
  readonly convexCharts: number
  readonly iterations: number
  readonly converged: boolean
}

/** Compute a detached, validated unwrap for the selected rest mesh. */
export function unwrapModelUv(request: UvUnwrapRequest): UvUnwrapResult {
  return new PreparedUvUnwrap(request).solve(request.pins, 'final', request.method ?? 'automatic')
}

/** Own reusable charts and the last valid solution for one source snapshot.
 * Layout of free charts uses a unit-tile grid. Pinned charts retain their
 * coordinates. Invalid proposals never replace the warm start. */
export class PreparedUvUnwrap {
  private readonly charts: readonly { chart: UvDiskChart; solver: PreparedLscmChart }[]
  private abfCharts?: readonly { chart: UvDiskChart; solver: PreparedLscmChart; iterations: number }[]
  private readonly cuts: readonly string[]
  private readonly metric: UvPoint
  private warm?: readonly (readonly UvPoint[])[]

  constructor({ topology, faceIds, autoCut, aspect }: UvUnwrapScope) {
    this.metric = squareUvMetric(aspect)
    const { charts, cuts } = extractUvDiskCharts(topology, faceIds, autoCut)
    this.cuts = cuts
    this.charts = charts.map(chart => ({ chart, solver: new PreparedLscmChart(chart) }))
  }

  /** Solve in square texels. Automatic unwrap tries LSCM first, then replaces
   * invalid chart candidates with convex seeds. A mixed layout that still
   * overlaps gets one all-convex attempt. Live callers use the LSCM default. */
  solve(pins: Readonly<Record<string, UvPin>>, quality: UvSolveQuality, method: UvUnwrapMethod = 'lscm'): UvUnwrapResult {
    if (Object.values(pins).some(pin => !validUvPin(pin))) throw new Error('Invalid UV pins.')
    const lscm = (index: number): ChartSolution => {
      const { chart, solver } = this.charts[index]
      return { chart, method: 'lscm', ...solver.solve(pins, this.metric, quality, this.warm?.[index]) }
    }
    const convex = (index: number): ChartSolution => {
      const { chart } = this.charts[index]
      return { chart, method: 'convex', ...solveConvexUv(chart, pins, this.metric) }
    }
    if (method === 'abf++') return this.solveAbf(pins, quality)
    if (method === 'arap' || method === 'slim') return this.accept(this.charts.map(({ chart, solver }) =>
      ({ chart, method, ...refineUvDisk(chart, solver, pins, this.metric, quality, method) })))
    if (method !== 'automatic') return this.accept(this.charts.map((_, index) => method === 'lscm' ? lscm(index) : convex(index)))

    const conformal = this.charts.map((_, index) => {
      try { return lscm(index) } catch (error) { return error instanceof Error ? error : new Error(String(error)) }
    })
    try {
      return this.accept(conformal.map(solution => {
        if (solution instanceof Error) throw solution
        return solution
      }))
    } catch (primary) {
      const mixed = conformal.map((solution, index) => {
        if (!(solution instanceof Error)) {
          try {
            validateUnwrappedUv(uvChartLayout(solution.chart, solution.points))
            return solution
          } catch { /* Replace the invalid chart with a convex seed. */ }
        }
        return convex(index)
      })
      if (mixed.some(solution => solution.method === 'lscm')) {
        try { return this.accept(mixed) } catch { /* Check all-convex placement next. */ }
      }
      try { return this.accept(mixed.map((solution, index) => solution.method === 'convex' ? solution : convex(index))) }
      catch (error) {
        throw new Error(`LSCM: ${primary instanceof Error ? primary.message : primary} Convex: ${error instanceof Error ? error.message : error}`)
      }
    }
  }

  /** Optimize angles once per chart, then reconstruct UVs with the current
   * pins. Prepared calls reuse the angle solution for the same mesh snapshot. */
  private solveAbf(pins: UvUnwrapRequest['pins'], quality: UvSolveQuality): UvUnwrapResult {
    this.abfCharts ??= this.charts.map(({ chart }) => {
      const { angles, iterations } = solveAbfAngles(chart)
      return { chart, solver: new PreparedLscmChart(chart, angles), iterations }
    })
    return this.accept(this.abfCharts.map(({ chart, solver, iterations }, index) => {
      const result = solver.solve(pins, this.metric, quality, this.warm?.[index])
      return { ...result, iterations: result.iterations + iterations, chart, method: 'abf++' }
    }))
  }

  /** Place free charts inside the tile, validate as a whole layout and retain
   * warm samples only after success. Pinned charts keep absolute UV units. */
  private accept(solutions: readonly ChartSolution[]): UvUnwrapResult {
    const free = solutions.filter(solution => !solution.pinned).length
    const columns = Math.ceil(Math.sqrt(free)), rows = Math.ceil(free / columns)
    const corners: Record<string, UvPoint> = {}, triangles: UvLayoutTriangle[] = []
    let cell = 0, iterations = 0, convexCharts = 0
    for (const { chart, points, pinned, method, iterations: steps } of solutions) {
      const placed = pinned ? points : fitChart(points, cell++, columns, rows)
      chart.vertices.forEach((refs, i) => { for (const corner of refs) corners[corner.id] = placed[i] })
      for (const triangle of uvChartLayout(chart, placed)) triangles.push(triangle)
      iterations += steps
      if (method === 'convex') convexCharts++
    }
    validateUnwrappedUv(triangles)
    this.warm = solutions.map(solution => solution.points)
    return { corners, cuts: this.cuts, chartCount: solutions.length, convexCharts, iterations,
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
