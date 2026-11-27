import { validUvPin, type UvPin, type UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { extractUvDiskCharts } from './uvDiskCharts'
import { solveLscm } from './solveLscm'
import { validateUnwrappedUv, type UvLayoutTriangle } from './validateUvLayout'

export interface UvUnwrapRequest {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly pins: Readonly<Record<string, UvPin>>
  readonly autoCut: boolean
  readonly aspect?: readonly [width: number, height: number]
}

export interface UvUnwrapResult {
  readonly corners: Readonly<Record<string, UvPoint>>
  readonly cuts: readonly string[]
  readonly chartCount: number
  readonly iterations: number
}

/** Compute a detached LSCM result for the selected rest mesh. Layout of free
 * charts uses a deterministic unit-tile grid. Pinned charts retain their
 * texture coordinates. A global layout gate applies to both placements. */
export function unwrapModelUv(request: UvUnwrapRequest): UvUnwrapResult {
  const { topology, faceIds, pins, autoCut } = request
  if (Object.values(pins).some(pin => !validUvPin(pin))) throw new Error('Invalid UV pins.')
  const [width, height] = request.aspect ?? [1, 1]
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0))
    throw new Error('Texture width and height must be positive.')
  const shortest = Math.min(width, height)
  const metric: UvPoint = [width / shortest, height / shortest]
  const { charts, cuts } = extractUvDiskCharts(topology, faceIds, autoCut)
  const solutions = charts.map(chart => ({ chart, ...solveLscm(chart, pins, metric) }))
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
  return { corners, cuts, chartCount: charts.length, iterations }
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
