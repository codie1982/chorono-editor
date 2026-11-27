import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import type { UvDiskChart } from './uvDiskCharts'
import { solveSparseUvRows, type UvLinearRow } from './sparseLeastSquares'

interface Targets {
  fixed: Map<number, UvPoint>
  soft: { vertex: number; point: UvPoint; weight: number }[]
}

/** Conformal solve over one triangulated disk. The real and imaginary rows
 * of the local Cauchy–Riemann residual are normalized by sqrt(2*area).
 * Fixed columns are eliminated exactly and soft pins add weighted rows.
 * Coordinates are solved in square texels and converted back to U/V.
 * Formula reference: Lévy et al., SIGGRAPH 2002, §§2.4–2.6.
 * https://brunolevy.github.io/papers/LSCM_SIGGRAPH_2002.pdf */
export function solveLscm(chart: UvDiskChart, pins: Readonly<Record<string, UvPin>>, metric: UvPoint) {
  const { fixed, soft } = userTargets(chart, pins)
  const pinned = !!(fixed.size || soft.length)
  const anchors = Array.from(fixed, ([vertex, point]) => ({ vertex, point })).concat(soft)
  const first = anchors[0]
  const origin: UvPoint = first?.point ?? [0, 0]
  // Two distinct targets remove the similarity nullspace. Add a gauge only
  // where there are too few authored constraints.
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

  const variables = new Int32Array(chart.vertices.length * 2).fill(-1), known = new Float64Array(variables.length)
  let count = 0
  chart.vertices.forEach((_, index) => {
    const fixedPoint = fixed.get(index)
    for (let axis = 0; axis < 2; axis++) {
      const component = 2 * index + axis
      if (fixedPoint) known[component] = (fixedPoint[axis] - origin[axis]) * metric[axis]
      else variables[component] = count++
    }
  })
  const rows: UvLinearRow[] = []
  for (const triangle of chart.triangles) {
    const ids = triangle.indices
    const [a, b, c] = ids.map(id => chart.vertices[id][0].position)
    const { dx, dy } = triangleGradient(a, b, c, triangle.faceId)
    const columns = ids.flatMap(id => [2 * id, 2 * id + 1])
    rows.push(constrainedRow(columns, dx.flatMap((weight, i) => [weight, -dy[i]]), 0, variables, known))
    rows.push(constrainedRow(columns, dy.flatMap((weight, i) => [weight, dx[i]]), 0, variables, known))
  }
  for (const { vertex, point, weight } of soft) {
    const strength = Math.sqrt(weight)
    for (let axis = 0; axis < 2; axis++)
      rows.push(constrainedRow([2 * vertex + axis], [strength], (point[axis] - origin[axis]) * metric[axis] * strength, variables, known))
  }
  const { values, iterations } = solveSparseUvRows(rows, count)
  const points = chart.vertices.map((_, id): UvPoint => {
    const exact = fixed.get(id)
    if (exact) return exact
    return [values[variables[2 * id]] / metric[0] + origin[0], values[variables[2 * id + 1]] / metric[1] + origin[1]]
  })
  return { points, pinned, iterations }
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

/** Move fixed-coordinate contributions to the row's right-hand side. */
function constrainedRow(columns: readonly number[], coefficients: readonly number[], target: number,
  variables: Int32Array, known: Float64Array): UvLinearRow {
  const indices: number[] = [], weights: number[] = []
  columns.forEach((column, i) => {
    const weight = coefficients[i]
    if (!weight) return
    if (variables[column] < 0) target -= known[column] * weight
    else {
      indices.push(variables[column]); weights.push(weight)
    }
  })
  return { indices, weights, target }
}
