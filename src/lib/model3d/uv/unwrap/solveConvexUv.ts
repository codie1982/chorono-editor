import type { UvPin, UvPoint } from '../modelUvChannels'
import { ConstrainedUvSystem } from './ConstrainedUvSystem'
import { sameUvPoint, uvPinTargets } from './uvPinTargets'
import type { UvDiskChart } from './uvDiskCharts'
import type { UvLinearRow } from './sparseLeastSquares'

/** Positive uniform Tutte embedding on a triangulated disk with a strictly
 * convex circular boundary. Solve with two interleaved edge-difference rows
 * per undirected edge, so each free vertex is the mean of its neighbors.
 * User constraints deform the convex seed in a separate solve and still
 * require the same flip and overlap validation as any other UV proposal.
 * https://doc.cgal.org/latest/Surface_mesh_parameterization/index.html */
export function solveConvexUv(chart: UvDiskChart, pins: Readonly<Record<string, UvPin>>, metric: UvPoint) {
  const { fixed, soft } = uvPinTargets(chart, pins)
  const pinned = fixed.size > 0 || soft.length > 0
  const boundary = new Map(chart.boundary.map((id, index): [number, UvPoint] => {
    const angle = index * 2 * Math.PI / chart.boundary.length
    return [id, [Math.cos(angle) / metric[0], Math.sin(angle) / metric[1]]]
  }))
  const rows = convexEdgeRows(chart)
  const count = chart.vertices.length, origin: UvPoint = [0, 0]
  const seedSystem = new ConstrainedUvSystem(count, rows, new Set(boundary.keys()), [])
  const seed = seedSystem.solve({ fixed: boundary, soft: [], metric, origin })
  if (!pinned) return { ...seed, pinned }

  const first = fixed.entries().next().value ?? (soft[0] && [soft[0].vertex, soft[0].point] as const)
  if (!first) return { ...seed, pinned }
  const second = Array.from(fixed.entries()).find(([id]) => id !== first[0])
  const points = fitToPins(seed.points, first, second, metric)
  if (!soft.length && Array.from(fixed).every(([id, point]) => sameUvPoint(point, points[id])))
    return { ...seed, points, pinned }

  const softVertices = new Set(soft.map(target => target.vertex))
  const constraints = new Map(chart.boundary.filter(id => !softVertices.has(id)).map(id => [id, points[id]]))
  for (const [id, point] of Array.from(fixed)) constraints.set(id, point)
  const system = new ConstrainedUvSystem(count, rows, new Set(constraints.keys()), soft)
  const rhs = Float64Array.from(rows, ({ indices: [a, b] }) =>
    (points[a >> 1][a % 2] - points[b >> 1][b % 2]) * metric[a % 2])
  const result = system.solve({ fixed: constraints, soft, metric, origin: first[1], initial: points, rhs })
  return { ...result, iterations: seed.iterations + result.iterations, pinned }
}

/** Each undirected triangle edge contributes equal positive weight. */
function convexEdgeRows(chart: UvDiskChart): UvLinearRow[] {
  const rows: UvLinearRow[] = [], used = new Set<number>()
  const width = chart.vertices.length
  for (const { indices } of chart.triangles) for (let side = 0; side < 3; side++) {
    const from = indices[side], to = indices[(side + 1) % 3]
    const key = Math.min(from, to) * width + Math.max(from, to)
    if (used.has(key)) continue
    used.add(key)
    for (let axis = 0; axis < 2; axis++) rows.push({ indices: [2 * from + axis, 2 * to + axis], weights: [1, -1] })
  }
  return rows
}

/** Place a seed with an orientation-preserving similarity in square texels.
 * One pin supplies a translation. Two exact pins also supply scale and angle. */
function fitToPins(points: readonly UvPoint[], first: readonly [number, UvPoint],
  second: readonly [number, UvPoint] | undefined, [mu, mv]: UvPoint): UvPoint[] {
  const [[u0, v0], [u, v]] = [points[first[0]], first[1]]
  let a = 1, b = 0
  if (second) {
    const x = (points[second[0]][0] - u0) * mu, y = (points[second[0]][1] - v0) * mv
    const dx = (second[1][0] - u) * mu, dy = (second[1][1] - v) * mv
    const lengthSquared = x * x + y * y
    if (!(lengthSquared > 1e-20)) throw new Error('The convex seed has coincident pin vertices.')
    a = (x * dx + y * dy) / lengthSquared
    b = (x * dy - y * dx) / lengthSquared
  }
  return points.map(([su, sv], id) => {
    if (id === first[0]) return first[1]
    if (id === second?.[0]) return second[1]
    const x = (su - u0) * mu, y = (sv - v0) * mv
    return [u + (a * x - b * y) / mu, v + (b * x + a * y) / mv]
  })
}
