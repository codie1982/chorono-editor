import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import type { UvDiskChart } from './uvDiskCharts'
import { SparseUvLeastSquares, type UvLinearRow, type UvSolveQuality } from './sparseLeastSquares'

interface Targets {
  fixed: Map<number, UvPoint>
  soft: { vertex: number; point: UvPoint; weight: number }[]
}

interface ConstrainedSystem {
  key: string
  variables: Int32Array
  fixedRows: readonly UvLinearRow[]
  solver: SparseUvLeastSquares
  freeCount: number
}

/** Conformal solve over one triangulated disk. Cache the area-weighted
 * geometry rows and elimination pattern while only the pin targets move.
 * Coordinates are solved in square texels and converted back to U/V.
 * Formula reference: Lévy et al., SIGGRAPH 2002, §§2.4–2.6.
 * https://brunolevy.github.io/papers/LSCM_SIGGRAPH_2002.pdf */
export class PreparedLscmChart {
  private readonly rows: readonly UvLinearRow[]
  private system?: ConstrainedSystem

  constructor(private readonly chart: UvDiskChart) {
    this.rows = chart.triangles.flatMap(triangle => {
      const ids = triangle.indices
      const [a, b, c] = ids.map(id => chart.vertices[id][0].position)
      const { dx, dy } = triangleGradient(a, b, c, triangle.faceId)
      const indices = ids.flatMap(id => [2 * id, 2 * id + 1])
      return [
        { indices, weights: dx.flatMap((weight, i) => [weight, -dy[i]]) },
        { indices, weights: dy.flatMap((weight, i) => [weight, dx[i]]) },
      ]
    })
  }

  /** Eliminate exact targets and solve the remaining UVs. The warm start
   * belongs to the last validated candidate in this same chart. */
  solve(pins: Readonly<Record<string, UvPin>>, metric: UvPoint, quality: UvSolveQuality, warm?: readonly UvPoint[]) {
    const chart = this.chart
    const { fixed, soft } = userTargets(chart, pins)
    const pinned = !!(fixed.size || soft.length)
    const anchors = Array.from(fixed, ([vertex, point]) => ({ vertex, point })).concat(soft)
    const first = anchors[0]
    const origin: UvPoint = first?.point ?? [0, 0]
    const independentlyAnchored = first && anchors.some(({ vertex, point }) => vertex !== first.vertex && !samePoint(point, first.point))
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

    const system = this.constrainedSystem(fixed, soft)
    const { variables } = system
    const known = new Float64Array(variables.length)
    for (const [vertex, point] of Array.from(fixed)) {
      for (let axis = 0; axis < 2; axis++) known[2 * vertex + axis] = (point[axis] - origin[axis]) * metric[axis]
    }
    const targets = system.fixedRows.map(row => {
      let target = 0
      for (let i = 0; i < row.indices.length; i++) target -= known[row.indices[i]] * row.weights[i]
      return target
    })
    for (const { point, weight } of soft) {
      for (let axis = 0; axis < 2; axis++) targets.push((point[axis] - origin[axis]) * metric[axis] * Math.sqrt(weight))
    }
    const initial = warm && new Float64Array(system.freeCount)
    if (initial && warm) warm.forEach((point, vertex) => {
      for (let axis = 0; axis < 2; axis++) {
        const variable = variables[2 * vertex + axis]
        if (variable >= 0) initial[variable] = (point[axis] - origin[axis]) * metric[axis]
      }
    })
    const { values, iterations, converged } = system.solver.solve(targets, quality, initial)
    const points = chart.vertices.map((_, id): UvPoint => {
      const exact = fixed.get(id)
      if (exact) return exact
      return [values[variables[2 * id]] / metric[0] + origin[0], values[variables[2 * id + 1]] / metric[1] + origin[1]]
    })
    return { points, pinned, iterations, converged }
  }

  /** Reuse the sparse index mapping and diagonal for an unchanged set of
   * exact constraints and weighted rows. The pin values are not in the key. */
  private constrainedSystem(fixed: Targets['fixed'], soft: Targets['soft']): ConstrainedSystem {
    const key = JSON.stringify([Array.from(fixed.keys()), soft.map(({ vertex, weight }) => [vertex, weight])])
    if (this.system?.key === key) return this.system
    const variables = new Int32Array(this.chart.vertices.length * 2).fill(-1)
    let freeCount = 0
    this.chart.vertices.forEach((_, vertex) => {
      if (!fixed.has(vertex)) for (let axis = 0; axis < 2; axis++) variables[2 * vertex + axis] = freeCount++
    })
    const fixedRows: UvLinearRow[] = []
    const rows = this.rows.map(({ indices, weights }) => {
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
    this.system = { key, variables, fixedRows, freeCount, solver: new SparseUvLeastSquares(rows, freeCount) }
    return this.system
  }
}

/** Validate and deduplicate corner-keyed targets on the actual chart vertices. */
function userTargets(chart: UvDiskChart, pins: Readonly<Record<string, UvPin>>): Targets {
  const fixed = new Map<number, UvPoint>(), soft: Targets['soft'] = []
  const hardOwners = new Map<string, number>()
  chart.vertices.forEach((corners, vertex) => {
    const seen = new Set<string>()
    for (const corner of corners) {
      const pin = pins[corner.id]
      if (!pin) continue
      const key = pin.uv.join(',')
      if (pin.weight === undefined) {
        const current = fixed.get(vertex)
        if (current && !samePoint(current, pin.uv)) throw new Error(`Conflicting hard pins at ${corner.vertexId}.`)
        const owner = hardOwners.get(key)
        if (owner !== undefined && owner !== vertex) throw new Error(`Chart ${chart.id} has coincident hard pins.`)
        hardOwners.set(key, vertex)
        fixed.set(vertex, pin.uv)
      } else {
        const target = `${key}/${pin.weight}`
        if (seen.has(target)) continue
        seen.add(target)
        soft.push({ vertex, point: pin.uv, weight: pin.weight })
      }
    }
  })
  return { fixed, soft }
}

/** Exact portable point equality. */
function samePoint(a: UvPoint, b: UvPoint): boolean { return a[0] === b[0] && a[1] === b[1] }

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

/** Area-weighted gradient of triangle hat functions in its oriented tangent
 * frame. Reject near-collinearity relative to the longest incident edge. */
function triangleGradient(a: UvPosition, b: UvPosition, c: UvPosition, faceId: string) {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [p, q, r] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const length = Math.hypot(x, y, z), second = Math.hypot(p, q, r)
  const area = Math.hypot(y * r - z * q, z * p - x * r, x * q - y * p)
  if (!(area > Math.max(length, second) ** 2 * 1e-12)) throw new Error(`Face ${faceId} has a degenerate triangle.`)
  const across = (x * p + y * q + z * r) / length, height = area / length, scale = Math.sqrt(area)
  return { dx: [-height / scale, height / scale, 0], dy: [(across - length) / scale, -across / scale, length / scale] }
}
