import { orient2d } from 'robust-predicates'
import { Mesh2DAdjacencyBuilder, Mesh2DTopologyValidator } from '@/lib/geometry/mesh2d'
import { meshEdgeKey, meshFaceQuads } from '@/lib/geometry/mesh2d/selection/MeshFaceTopology'
import type { Mesh2DGeometry, Mesh2DSource } from '@/lib/types/mesh2d'
import type { Xpbd2DDistance } from '../xpbd'

export const CLOTH_MAX_NODES = 8192
const MAX_TRIANGLES = 32_768
const MAX_DISTANCE_CONSTRAINTS = 65_536
const MAX_BEND_CANDIDATES = 1_000_000
const BEND_COSINE_LIMIT = -Math.cos(Math.PI / 6)

type NodePair = readonly [number, number]

interface ClothMaterial {
  readonly surfaceDensityKgPerSquareMeter: number
  readonly stretchCompliance: number
  readonly shearCompliance: number
  readonly bendCompliance: number
}

interface Input {
  readonly geometry: Mesh2DGeometry
  readonly meshSource: Mesh2DSource
  readonly restPositionsMeters: Float64Array
  readonly cloth: ClothMaterial
  readonly pinVertexIds: readonly string[]
}

export interface ClothTopology {
  readonly stretch: readonly Xpbd2DDistance[]
  readonly shear: readonly Xpbd2DDistance[]
  readonly bend: readonly Xpbd2DDistance[]
  /** Per-node area-lumped mass before a pin's solver weight is set to zero. */
  readonly massesKg: Float64Array
  readonly inverseMasses: Float64Array
  readonly pinIndices: readonly number[]
}

const validator = new Mesh2DTopologyValidator()
const adjacency = new Mesh2DAdjacencyBuilder()

/**
 * Compile one fixed-topology, +Y-down planar sheet for the shared XPBD solver.
 *
 * Stretch follows the true authored edges. A convex logical quad replaces
 * the renderer diagonal with both shear diagonals. For triangular regions,
 * opposite vertices across an interior edge give an independent shear chord
 * when it crosses the shared edge strictly inside both segments. Bend uses
 * near-opposite two-hop structural neighbors (within 30° of straight).
 * Pairs are disjoint between categories and ordered by source vertex index.
 *
 * Each rest triangle contributes one third of density × area to each vertex.
 * Vertices remain in source index order. Pin ids resolve exactly, and an
 * ambiguous coincident boundary seam is diagnosed instead of welding UV
 * vertices or allowing an intended seam to tear. Borrowed geometry and UVs
 * are never modified. Only packed solver masses and constraints are returned.
 */
export function compileClothTopology(input: Input): ClothTopology {
  const { geometry, meshSource, restPositionsMeters: rest, cloth, pinVertexIds } = input
  const { topology } = geometry
  const count = topology.vertexIds.length
  validateSource(input)
  const connectivity = adjacency.build(topology)
  assertNoCoincidentBoundarySeams(geometry, connectivity.boundaryEdges.map(edge => edge.vertices))
  const { stretch, shear, bend } = clothPairs(geometry, meshSource, rest, connectivity.edges)
  if (stretch.size + shear.size + bend.size > MAX_DISTANCE_CONSTRAINTS) {
    throw new RangeError('Cloth topology exceeds the distance constraint budget. Reduce mesh detail.')
  }

  const massesKg = lumpTriangleMasses(rest, topology.triangleIndices, count, cloth.surfaceDensityKgPerSquareMeter)
  const inverseMasses = Float64Array.from(massesKg, mass => 1 / mass)
  const requestedPins = new Set(pinVertexIds)
  const pinIndices = topology.vertexIds.flatMap((id, index) => requestedPins.has(id) ? [index] : [])
  if (requestedPins.size !== pinVertexIds.length || pinIndices.length !== requestedPins.size) {
    throw new Error('Cloth pins no longer match the current mesh vertex ids.')
  }
  pinIndices.forEach(index => { inverseMasses[index] = 0 })
  return {
    stretch: prepareDistances(stretch, rest, cloth.stretchCompliance),
    shear: prepareDistances(shear, rest, cloth.shearCompliance),
    bend: prepareDistances(bend, rest, cloth.bendCompliance),
    massesKg, inverseMasses, pinIndices,
  }
}

/** Bound mesh admission before adjacency allocates its incidence tables. */
function validateSource({ geometry, restPositionsMeters: rest, cloth }: Input): void {
  const count = geometry.topology.vertexIds.length
  const triangleCount = geometry.topology.triangleIndices.length / 3
  if (count < 3 || count > CLOTH_MAX_NODES || triangleCount < 1 || triangleCount > MAX_TRIANGLES
    || rest.length !== count * 2 || rest.some(value => !Number.isFinite(value))) {
    throw new RangeError('Cloth source exceeds the planar mesh budget or has invalid nodes.')
  }
  const validation = validator.validate(geometry)
  if (!validation.valid || validation.diagnostics.some(item => item.code === 'orphan-vertex')) {
    const message = validation.diagnostics.find(item => item.severity === 'error' || item.code === 'orphan-vertex')?.message
    throw new Error(`Cloth requires a valid referenced Mesh2D topology. ${message ?? ''}`)
  }
  if (!Number.isFinite(cloth.surfaceDensityKgPerSquareMeter) || cloth.surfaceDensityKgPerSquareMeter <= 0
    || [cloth.stretchCompliance, cloth.shearCompliance, cloth.bendCompliance].some(value => !Number.isFinite(value) || value < 0)) {
    throw new RangeError('Cloth density must be positive and compliances finite and non-negative.')
  }
}

/** Structural and shear pairs come from logical faces. A concave quad uses
 * its authored triangles because its alternate diagonal lies outside it. */
function clothPairs(geometry: Mesh2DGeometry, source: Mesh2DSource, rest: Float64Array,
  edges: ReturnType<Mesh2DAdjacencyBuilder['build']>['edges']) {
  const stretch = new Map<string, NodePair>(), shear = new Map<string, NodePair>()
  const quadTriangles = new Set<string>(), hiddenDiagonals = new Set<string>()
  const quads = meshFaceQuads(geometry, source)
  for (let i = 0; i < quads.length; i += 4) {
    const [a, b, c, d] = [quads[i], quads[i + 1], quads[i + 2], quads[i + 3]]
    if (!crossesStrictly(rest, a, c, b, d)) continue
    quadTriangles.add(triangleKey(a, b, c))
    quadTriangles.add(triangleKey(a, c, d))
    hiddenDiagonals.add(meshEdgeKey(a, c))
    addPair(shear, a, c)
    addPair(shear, b, d)
  }

  const triangles = geometry.topology.triangleIndices
  for (const edge of edges) {
    const [a, b] = edge.vertices
    if (!hiddenDiagonals.has(meshEdgeKey(a, b))) addPair(stretch, a, b)
    if (edge.triangleIndices.length !== 2 || hiddenDiagonals.has(meshEdgeKey(a, b))) continue
    const first = edge.triangleIndices[0] * 3, second = edge.triangleIndices[1] * 3
    if (quadTriangles.has(triangleKey(triangles[first], triangles[first + 1], triangles[first + 2]))
      && quadTriangles.has(triangleKey(triangles[second], triangles[second + 1], triangles[second + 2]))) continue
    const c = triangleOpposite(triangles, first, a, b), d = triangleOpposite(triangles, second, a, b)
    if (c !== d && crossesStrictly(rest, a, b, c, d)) addPair(shear, c, d)
  }
  stretch.forEach((_, key) => shear.delete(key))
  const bend = bendPairs(stretch, shear, rest)
  return { stretch, shear, bend }
}

/** Connect near-straight structural two-hop paths across the common node.
 * The angle test uses only the fixed planar rest positions. */
function bendPairs(stretch: ReadonlyMap<string, NodePair>, shear: ReadonlyMap<string, NodePair>, rest: Float64Array): Map<string, NodePair> {
  const neighbors = Array.from({ length: rest.length / 2 }, () => [] as number[])
  stretch.forEach(([a, b]) => { neighbors[a].push(b); neighbors[b].push(a) })
  if (neighbors.reduce((pairs, list) => pairs + list.length * (list.length - 1) / 2, 0) > MAX_BEND_CANDIDATES) {
    throw new RangeError('Cloth has too many bend neighbors. Reduce the mesh edge density.')
  }
  const result = new Map<string, NodePair>()
  neighbors.forEach((list, middle) => {
    const mx = rest[middle * 2], my = rest[middle * 2 + 1]
    for (let i = 0; i < list.length; i++) {
      const a = list[i], ax = rest[a * 2] - mx, ay = rest[a * 2 + 1] - my
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j], bx = rest[b * 2] - mx, by = rest[b * 2 + 1] - my
        if (ax * bx + ay * by > BEND_COSINE_LIMIT * Math.hypot(ax, ay) * Math.hypot(bx, by)) continue
        const key = meshEdgeKey(a, b)
        if (!stretch.has(key) && !shear.has(key)) addPair(result, a, b)
      }
    }
  })
  return result
}

/** A topological boundary with identical coordinates at both ends can encode
 * a duplicate UV seam. Preserve authored connectivity and require resolution. */
function assertNoCoincidentBoundarySeams(geometry: Mesh2DGeometry, edges: readonly NodePair[]): void {
  const { positions } = geometry
  const seen = new Set<string>()
  const coord = (index: number) => `${positions[index * 2]},${positions[index * 2 + 1]}`
  for (const [start, end] of edges) {
    const a = coord(start), b = coord(end)
    const key = a < b ? `${a}:${b}` : `${b}:${a}`
    if (seen.has(key)) throw new Error('Cloth has coincident boundary edges with separate vertex ids. Join the physical seam before baking.')
    seen.add(key)
  }
}

/** One third of a rest triangle's kg goes to each of its three nodes. */
function lumpTriangleMasses(rest: Float64Array, triangles: readonly number[], count: number, density: number): Float64Array {
  const masses = new Float64Array(count)
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2
    const areaTwice = (rest[b] - rest[a]) * (rest[c + 1] - rest[a + 1]) - (rest[b + 1] - rest[a + 1]) * (rest[c] - rest[a])
    if (!Number.isFinite(areaTwice) || areaTwice <= 1e-20) throw new RangeError('Cloth has a collapsed or inverted rest triangle.')
    const lump = density * areaTwice / 6
    masses[triangles[i]] += lump
    masses[triangles[i + 1]] += lump
    masses[triangles[i + 2]] += lump
  }
  if (masses.some(mass => !Number.isFinite(mass) || mass <= 0 || !Number.isFinite(1 / mass))) {
    throw new RangeError('Cloth node masses must be positive and finite.')
  }
  return masses
}

/** Stable ordered rest lengths in metres and compliance in m/N. */
function prepareDistances(pairs: ReadonlyMap<string, NodePair>, rest: Float64Array, compliance: number): Xpbd2DDistance[] {
  return Array.from(pairs.values()).sort(([a, b], [c, d]) => a - c || b - d).map(([a, b]) => {
    const restLengthMeters = Math.hypot(rest[b * 2] - rest[a * 2], rest[b * 2 + 1] - rest[a * 2 + 1])
    if (restLengthMeters <= 1e-12 || !Number.isFinite(restLengthMeters)) {
      throw new Error('Cloth has a collapsed rest-distance constraint.')
    }
    return { a, b, restLengthMeters, complianceMetersPerNewton: compliance }
  })
}

/** Deduplicate a solver edge using the existing undirected Mesh2D key. */
function addPair(pairs: Map<string, NodePair>, a: number, b: number): void {
  const key = meshEdgeKey(a, b)
  if (!pairs.has(key)) pairs.set(key, a < b ? [a, b] : [b, a])
}

/** Orientation-independent triangle key for quad face ownership. */
function triangleKey(a: number, b: number, c: number): string {
  return [a, b, c].sort((x, y) => x - y).join(':')
}

/** The index outside the two already verified shared endpoints. */
function triangleOpposite(triangles: readonly number[], offset: number, a: number, b: number): number {
  const x = triangles[offset], y = triangles[offset + 1]
  return x !== a && x !== b ? x : y !== a && y !== b ? y : triangles[offset + 2]
}

/** Both diagonals must cross in their interiors. Robust predicates distinguish
 * proper intersections from concave cells and degenerate contacts. */
function crossesStrictly(rest: Float64Array, a: number, b: number, c: number, d: number): boolean {
  const side = (u: number, v: number, w: number) => Math.sign(orient2d(
    rest[u * 2], rest[u * 2 + 1], rest[v * 2], rest[v * 2 + 1], rest[w * 2], rest[w * 2 + 1],
  ))
  return side(a, b, c) * side(a, b, d) === -1 && side(c, d, a) * side(c, d, b) === -1
}
