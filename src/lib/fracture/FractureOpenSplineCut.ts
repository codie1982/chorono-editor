import cdt2d from 'cdt2d'
import { MeshUVSampler } from '@/lib/geometry/mesh2d'
import { ringArea } from '@/lib/geometry/planar'
import type { FracturePoint2D } from '@/lib/types/fracture'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import { createFractureCrackGraph, createFractureCutGraph, fractureCutEdgeKey, type FractureCutGraph } from './FractureCutGraph'
import { DEFAULT_FRACTURE_GENERATION_BUDGETS } from './FractureGenerationHierarchyCompiler'
import { FractureRegionClipper, type FractureClippedRegionComponent, type FracturePartitionTriangle } from './FractureRegionClipper'
import type { FractureSourceRegion } from './FractureSourceRegionCompiler'

const TRIANGLE_LIMIT = DEFAULT_FRACTURE_GENERATION_BUDGETS.maxTriangles

/**
 * Split a validated source region across a simple, already sampled open path.
 * Source-local pixels in, detached immutable components out. The path has
 * zero width. CDT preserves both the original triangle constraints and the
 * exact split guide subedges. Material ownership is tested inside each
 * conforming cell and verified per original triangle before returning.
 * Only the guide subedges block connectivity. UVs derive from the owning
 * face, holes remain empty and no epsilon strip is subtracted. Tangencies,
 * unresolved constraints and nonseparating paths report a diagnosis.
 */
export function splitFractureRegionByOpenPath(
  source: FractureSourceRegion, path: readonly FracturePoint2D[], idPrefix: string,
): readonly FractureClippedRegionComponent[] {
  return splitFractureConstraints(source, idPrefix, 'Spline Cut', uv => createFractureCutGraph(source.geometry, path, uv))
}

/** Partition a traced raster crack network. Branches may share ends and
 * closed loops can enclose material. Dangling branches leave it connected.
 * Every output retains the original area and source-face UV interpolation. */
export function splitFractureRegionByCrackPaths(
  source: FractureSourceRegion, paths: readonly (readonly FracturePoint2D[])[], idPrefix: string,
): readonly FractureClippedRegionComponent[] {
  return splitFractureConstraints(source, idPrefix, 'Mask Map', uv => createFractureCrackGraph(source.geometry, paths, uv))
}

/** Use the same material coverage and cut connector for each arrangement. */
function splitFractureConstraints(source: FractureSourceRegion, idPrefix: string, label: 'Spline Cut' | 'Mask Map',
  arrange: (uv: MeshUVSampler) => FractureCutGraph): readonly FractureClippedRegionComponent[] {
  if (source.geometry.topology.triangleIndices.length / 3 > TRIANGLE_LIMIT) {
    throw new RangeError(label + ' source exceeds the shared fracture triangle budget.')
  }
  const uv = new MeshUVSampler(source.geometry)
  const graph = arrange(uv)
  const cells = materialCells(graph, source.geometry, uv, label)
  const barriers = graph.barriers.map(([a, b]) => [graph.points[a], graph.points[b]] as const)
  const result = new FractureRegionClipper().assembleCut(source.geometry, cells, barriers, uv, idPrefix, label)
  if (result.length > DEFAULT_FRACTURE_GENERATION_BUDGETS.maxFragments) {
    throw new RangeError(label + ' exceeded the shared fracture fragment budget.')
  }
  const area = result.reduce((total, item) => total + item.areaPx2, 0)
  if (Math.abs(area - source.areaPx2) > areaTolerance(source.areaPx2)) {
    throw new Error(label + ' does not preserve the filled source area.')
  }
  return result
}

/** Triangulate all finite arrangement cells, including holes and exterior.
 * Their exact original triangle owner distinguishes material from empty space
 * without toggling parity at the non-boundary source or guide constraints. */
function materialCells(graph: FractureCutGraph, geometry: Mesh2DGeometry, uv: MeshUVSampler, label: string): FracturePartitionTriangle[] {
  const points = graph.points.map(({ x, y }) => [x, y] as const)
  const triangles = cdt2d(points, graph.edges, { delaunay: true, interior: true, exterior: true, infinity: false })
  const realizedEdges = new Set<string>()
  const areaBySource = new Float64Array(geometry.topology.triangleIndices.length / 3)
  const result: FracturePartitionTriangle[] = []
  for (const [a, b, c] of triangles) {
    realizedEdges.add(fractureCutEdgeKey(a, b))
    realizedEdges.add(fractureCutEdgeKey(b, c))
    realizedEdges.add(fractureCutEdgeKey(c, a))
    const p = graph.points[a], q = graph.points[b], r = graph.points[c]
    const sourceTriangleOffset = uv.triangleOffsetAt(p.x + (q.x - p.x + r.x - p.x) / 3,
      p.y + (q.y - p.y + r.y - p.y) / 3, 0)
    if (sourceTriangleOffset === null) continue
    const area = ringArea([p, q, r])
    if (Math.abs(area) <= 1e-10) {
      throw new Error(label + ' creates a triangle below the numeric area resolution. Adjust the cut away from near-coincident edges.')
    }
    areaBySource[sourceTriangleOffset / 3] += Math.abs(area)
    result.push({ sourceTriangleOffset, points: area > 0 ? [p, q, r] : [p, r, q] })
    if (result.length > TRIANGLE_LIMIT) throw new RangeError(label + ' output exceeds the shared fracture triangle budget.')
  }
  if (graph.edges.some(([start, end]) => !realizedEdges.has(fractureCutEdgeKey(start, end)))) {
    throw new Error(label + ' could not resolve all source and guide constraints. Try a simpler cut.')
  }
  assertCellCoverage(geometry, areaBySource, label)
  return result
}

/** Each original face retains its area, so an exterior/hole cell cannot
 * balance a lost interior cell or cross a UV seam unnoticed. */
function assertCellCoverage(geometry: Mesh2DGeometry, areaBySource: Float64Array, label: string): void {
  const { positions, topology: { triangleIndices } } = geometry
  const pointAt = (vertex: number) => ({ x: positions[vertex * 2], y: positions[vertex * 2 + 1] })
  for (let i = 0; i < areaBySource.length; i++) {
    const face = triangleIndices.slice(3 * i, 3 * i + 3).map(pointAt)
    const area = Math.abs(ringArea(face))
    if (Math.abs(area - areaBySource[i]) > areaTolerance(area)) {
      throw new Error(label + ' does not preserve an authored triangle. Adjust the cut away from ambiguous contacts.')
    }
  }
}

/** Existing Voronoi source-area relative tolerance with finite local-px floor. */
function areaTolerance(areaPx2: number): number {
  return Math.max(1e-8, areaPx2 * 1e-7)
}
