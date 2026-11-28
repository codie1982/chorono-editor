import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvDiskChart } from './uvDiskCharts'
import type { UvLinearRow, UvSolveQuality } from './sparseLeastSquares'
import { ConstrainedUvSystem } from './ConstrainedUvSystem'
import { sameUvPoint, uvPinTargets, type UvWeightedTarget } from './uvPinTargets'
import { uvTriangleGradient } from './uvTriangleGradient'
import { uvConformalRows } from './uvConformalRows'

/** Conformal solve over one triangulated disk. Cache the area-weighted
 * geometry rows and elimination pattern while only the pin targets move.
 * Coordinates are solved in square texels and converted back to U/V.
 * Optional ABF++ angles replace the source triangle shapes during angle-to-UV
 * reconstruction. Hard and weighted targets use the same eliminated system.
 * Formula reference: Lévy et al., SIGGRAPH 2002, §§2.4–2.6.
 * https://brunolevy.github.io/papers/LSCM_SIGGRAPH_2002.pdf */
export class PreparedLscmChart {
  private readonly rows: readonly UvLinearRow[]
  private system?: { key: string; solver: ConstrainedUvSystem }

  constructor(private readonly chart: UvDiskChart, angles?: Float64Array) {
    this.rows = chart.triangles.flatMap((triangle, index) => {
      const ids = triangle.indices
      if (angles) {
        // Sine-law triangles preserve the solved angles. The conformal rows
        // remove each local reference triangle's arbitrary length scale.
        const first = 3 * index
        const a = angles[first], b = angles[first + 1], c = angles[first + 2]
        const length = Math.sin(b)
        return uvConformalRows({ indices: ids, ...uvTriangleGradient(
          [0, 0, 0], [Math.sin(c), 0, 0], [length * Math.cos(a), length * Math.sin(a), 0], triangle.faceId) })
      }
      const [a, b, c] = ids.map(id => chart.vertices[id][0].position)
      return uvConformalRows({ indices: ids, ...uvTriangleGradient(a, b, c, triangle.faceId) })
    })
  }

  /** Eliminate exact targets and solve the remaining UVs. The warm start
   * belongs to the last validated candidate in this same chart. */
  solve(pins: Readonly<Record<string, UvPin>>, metric: UvPoint, quality: UvSolveQuality, warm?: readonly UvPoint[]) {
    const chart = this.chart
    const { fixed, soft } = uvPinTargets(chart, pins)
    const pinned = !!(fixed.size || soft.length)
    const anchors = Array.from(fixed, ([vertex, point]) => ({ vertex, point })).concat(soft)
    const first = anchors[0]
    const origin: UvPoint = first?.point ?? [0, 0]
    const independentlyAnchored = first && anchors.some(({ vertex, point }) => vertex !== first.vertex && !sameUvPoint(point, first.point))
    if (!independentlyAnchored) {
      if (anchors.some(({ vertex }) => vertex !== first?.vertex))
        throw new Error(`Chart ${chart.id} has coincident pin targets.`)
      const from = first?.vertex ?? farthestBoundary(chart, chart.boundary[0])
      const to = farthestBoundary(chart, from)
      if (!first) fixed.set(from, origin)
      const previous = chart.vertices[to][0].uv
      const separation = Math.hypot((previous[0] - origin[0]) * metric[0], (previous[1] - origin[1]) * metric[1])
      fixed.set(to, first && separation > 1e-8 ? previous : [origin[0] + 1 / metric[0], origin[1]])
    }

    const solver = this.constrainedSystem(fixed, soft)
    return { ...solver.solve({ fixed, soft, metric, origin, quality, initial: warm }), pinned }
  }

  /** Reuse the eliminated matrix while target values and warm iterates change. */
  private constrainedSystem(fixed: ReadonlyMap<number, UvPoint>, soft: readonly UvWeightedTarget[]): ConstrainedUvSystem {
    const key = JSON.stringify([Array.from(fixed.keys()), soft.map(({ vertex, weight }) => [vertex, weight])])
    if (this.system?.key === key) return this.system.solver
    const solver = new ConstrainedUvSystem(this.chart.vertices.length, this.rows, new Set(fixed.keys()), soft)
    this.system = { key, solver }
    return solver
  }
}

/** Choose a stable opposite boundary vertex in mesh-local geometry units. */
function farthestBoundary(chart: UvDiskChart, id: number): number {
  const [x, y, z] = chart.vertices[id][0].position
  let distance = 0, selected = id
  for (const vertex of chart.boundary) {
    const p = chart.vertices[vertex][0].position
    const next = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2
    if (next > distance) {
      distance = next
      selected = vertex
    }
  }
  if (selected === id) throw new Error(`Chart ${chart.id} has no distinct boundary anchors.`)
  return selected
}
