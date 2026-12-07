import { orient2d } from 'robust-predicates'
import { assertSimplePolyline, closedSegmentsMeet } from '@/lib/geometry/planar'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'
import type { MeshUVSampler } from '@/lib/geometry/mesh2d'
import type { FracturePoint2D } from '@/lib/types/fracture'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'

const WELD_SCALE = 1e8
const BOUNDARY_SNAP_SQ = 1e-16
const MAX_CUT_GRAPH_POINTS = 8192
const MAX_CUT_GRAPH_EDGES = 16384
export const MAX_FRACTURE_CUT_PATH_POINTS = 1024

type Pair = readonly [number, number]
type GraphEdge = { readonly start: number; readonly end: number; readonly breaks: Set<number>; uses: number }

export interface FractureCutGraph {
  readonly points: readonly FracturePoint2D[]
  readonly edges: readonly Pair[]
  readonly barriers: readonly Pair[]
}

/**
 * Build a detached planar straight-line graph in source-local pixels. Every
 * authored triangulation edge is a constraint, including UV seams. Split all
 * contacts with the open polyline on both incident constraints and share one
 * positional vertex for each contact. The weld key uses the clipper's 1e-8 px
 * resolution for identity; exposed coordinates are never rounded to that grid.
 */
export function createFractureCutGraph(
  source: Mesh2DGeometry, path: readonly FracturePoint2D[], sourceTriangles: MeshUVSampler,
): FractureCutGraph {
  if (path.length > MAX_FRACTURE_CUT_PATH_POINTS) {
    throw new RangeError('Spline Cut path exceeds the sampled-point budget. Reduce curve detail or noise.')
  }
  if (path.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error('Spline Cut requires a finite open path.')
  }
  assertSimplePolyline(path)
  const builder = new CutGraphBuilder(source)
  return builder.splitWith([path], sourceTriangles, 'Spline Cut')
}

/**
 * Arrange open and closed source-local crack paths. Shared branch vertices and
 * intersections are welded on the same grid as Spline Cut. Interior ends
 * remain as constraints and only divide material when connectivity changes.
 */
export function createFractureCrackGraph(
  source: Mesh2DGeometry, paths: readonly (readonly FracturePoint2D[])[], sourceTriangles: MeshUVSampler,
): FractureCutGraph {
  const pointCount = paths.reduce((total, path) => total + path.length, 0)
  if (pointCount > MAX_FRACTURE_CUT_PATH_POINTS) throw new RangeError('Mask Map exceeds the shared crack-point budget.')
  if (!paths.length || paths.some(path => path.length < 2
    || path.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y)))) {
    throw new Error('Mask Map requires finite crack paths with at least two points.')
  }
  return new CutGraphBuilder(source).splitWith(paths, sourceTriangles, 'Mask Map')
}

/** Mutable, one-shot arrangement of edge split lists and welded point indices.
 * Owns temporary arrays only. The caller owns the resulting graph afterwards. */
class CutGraphBuilder {
  private readonly points: FracturePoint2D[] = []
  private readonly pointIds = new Map<string, number>()
  private readonly meshEdges = new Map<string, GraphEdge>()

  constructor(source: Mesh2DGeometry) {
    const { positions, topology: { triangleIndices } } = source
    for (let i = 0; i < triangleIndices.length; i += 3) {
      const ids = triangleIndices.slice(i, i + 3).map(vertex => (
        this.vertex({ x: positions[2 * vertex], y: positions[2 * vertex + 1] })
      ))
      for (let j = 0; j < ids.length; j++) {
        const start = ids[j], end = ids[(j + 1) % ids.length]
        if (start === end) throw new Error('Spline Cut source edge is below the positional resolution.')
        const key = fractureCutEdgeKey(start, end)
        const edge = this.meshEdges.get(key)
        if (edge) {
          if (++edge.uses > 2) throw new Error('Spline Cut requires a non-branching source triangle boundary.')
        } else {
          this.meshEdges.set(key, makeEdge(start, end))
        }
      }
    }
  }

  /** Split both families at every contact. Source edges are enumerated once,
   * regardless of whether the source has duplicated UV seam vertices. */
  splitWith(paths: readonly (readonly FracturePoint2D[])[], sourceTriangles: MeshUVSampler,
    label: 'Spline Cut' | 'Mask Map'): FractureCutGraph {
    const strict = label === 'Spline Cut'
    const guideEdges = paths.flatMap(path => {
      const ids = path.map((point, index) => index === 0 || index === path.length - 1
        ? this.boundaryEndpoint(point, sourceTriangles, strict) : this.vertex(point))
      return ids.slice(1).map((id, index) => makeEdge(ids[index], id))
    })
    const meshEdges = Array.from(this.meshEdges.values())
    for (let i = 0; i < guideEdges.length; i++) {
      const guide = guideEdges[i]
      if (guide.start === guide.end) throw new Error(label + ' contains an edge below the positional resolution.')
      for (const source of meshEdges) this.splitContact(guide, source, strict && source.uses === 1)
      if (!strict) {
        for (let j = 0; j < i; j++) this.splitContact(guide, guideEdges[j], false)
      }
    }
    const barriers = new Map<string, Pair>(), edges = new Map<string, Pair>()
    this.meshEdges.forEach(edge => this.emit(edge, edges))
    guideEdges.forEach(edge => this.emit(edge, barriers))
    barriers.forEach((edge, key) => edges.set(key, edge))
    if (edges.size > MAX_CUT_GRAPH_EDGES) throw new RangeError(label + ' constraint budget exceeded. Reduce guide or source topology detail.')
    return { points: this.points, edges: Array.from(edges.values()), barriers: Array.from(barriers.values()) }
  }

  /** Snap only an endpoint already within positional tolerance of a material
   * boundary. The single Spline tool requires both ends across material. */
  private boundaryEndpoint(p: FracturePoint2D, sourceTriangles: MeshUVSampler, strict: boolean): number {
    let nearest: { edge: GraphEdge; distanceSq: number; t: number } | undefined
    for (const edge of Array.from(this.meshEdges.values())) {
      if (edge.uses !== 1) continue
      const a = this.points[edge.start], b = this.points[edge.end]
      const { dSq, t } = distToSegmentSq(p.x, p.y, a.x, a.y, b.x, b.y)
      if (dSq <= BOUNDARY_SNAP_SQ && (!nearest || dSq < nearest.distanceSq)) nearest = { edge, distanceSq: dSq, t }
    }
    if (nearest) {
      const { edge, t } = nearest
      const id = this.vertex(interpolate(this.points[edge.start], this.points[edge.end], t))
      edge.breaks.add(id)
      return id
    }
    if (strict && sourceTriangles.triangleOffsetAt(p.x, p.y, 0) !== null) {
      throw new Error('Spline Cut has an open endpoint inside the source. Extend the path to the material boundary or outside it.')
    }
    return this.vertex(p)
  }

  /** Split a robust closed-contact result. When collinear, the common
   * endpoints already give all subedges, including internal edge cuts. */
  private splitContact(guide: GraphEdge, edge: GraphEdge, rejectBoundaryOverlap: boolean): void {
    const a = this.points[guide.start], b = this.points[guide.end]
    const c = this.points[edge.start], d = this.points[edge.end]
    if (!boxesMeet(a, b, c, d) || !closedSegmentsMeet(a, b, c, d)) return
    const shared = new Set<number>()
    if (liesOn(a, c, d)) shared.add(guide.start)
    if (liesOn(b, c, d)) shared.add(guide.end)
    if (liesOn(c, a, b)) shared.add(edge.start)
    if (liesOn(d, a, b)) shared.add(edge.end)
    if (shared.size > 1 && rejectBoundaryOverlap) {
      throw new Error('Spline Cut overlaps a source boundary. Move that segment across the material.')
    }
    if (!shared.size) {
      const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y
      const divisor = sx * ry - sy * rx
      if (!Number.isFinite(divisor) || divisor === 0) throw new Error('Spline Cut intersects near-parallel edges beyond numeric resolution.')
      // Interpolate along the source edge. One shared point is inserted on
      // both edges, so a UV seam can never introduce a positional gap.
      const t = Math.max(0, Math.min(1, ((a.x - c.x) * ry - (a.y - c.y) * rx) / divisor))
      shared.add(this.vertex(interpolate(c, d, t)))
    }
    shared.forEach(id => { guide.breaks.add(id); edge.breaks.add(id) })
  }

  /** Weld numerical contact identity without changing any accepted coordinates. */
  private vertex(point: FracturePoint2D): number {
    const key = `${Math.round(point.x * WELD_SCALE)}:${Math.round(point.y * WELD_SCALE)}`
    const prior = this.pointIds.get(key)
    if (prior !== undefined) return prior
    if (this.points.length >= MAX_CUT_GRAPH_POINTS) {
      throw new RangeError('Spline Cut intersection budget exceeded. Reduce guide or source topology detail.')
    }
    const id = this.points.length
    this.points.push({ x: point.x, y: point.y })
    this.pointIds.set(key, id)
    return id
  }

  /** Emit intervals in monotone parametric order with canonical endpoint IDs. */
  private emit(edge: GraphEdge, output: Map<string, Pair>): void {
    const a = this.points[edge.start], b = this.points[edge.end]
    const order = (id: number) => {
      const p = this.points[id]
      return (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)
    }
    const sorted = Array.from(edge.breaks).sort((left, right) => order(left) - order(right) || left - right)
    for (let i = 1; i < sorted.length; i++) {
      const start = sorted[i - 1], end = sorted[i]
      output.set(fractureCutEdgeKey(start, end), start < end ? [start, end] : [end, start])
    }
  }
}

/** Positional undirected edge identity shared with the finite CDT check. */
export function fractureCutEdgeKey(start: number, end: number): string {
  return start < end ? `${start}:${end}` : `${end}:${start}`
}

/** Initialize one segment's endpoints and usage count. */
function makeEdge(start: number, end: number): GraphEdge {
  return { start, end, uses: 1, breaks: new Set([start, end]) }
}

/** Linear interpolation preserves exact endpoints at 0 and 1. */
function interpolate(a: FracturePoint2D, b: FracturePoint2D, fraction: number): FracturePoint2D {
  return fraction === 0 ? a : fraction === 1 ? b
    : { x: a.x + fraction * (b.x - a.x), y: a.y + fraction * (b.y - a.y) }
}

/** Cheap inclusive rejection before adaptive orientation/intersection. */
function boxesMeet(a: FracturePoint2D, b: FracturePoint2D, c: FracturePoint2D, d: FracturePoint2D): boolean {
  return Math.max(a.x, b.x) >= Math.min(c.x, d.x) && Math.max(c.x, d.x) >= Math.min(a.x, b.x)
    && Math.max(a.y, b.y) >= Math.min(c.y, d.y) && Math.max(c.y, d.y) >= Math.min(a.y, b.y)
}

/** Exact collinear contact on a closed segment. */
function liesOn(p: FracturePoint2D, a: FracturePoint2D, b: FracturePoint2D): boolean {
  return orient2d(a.x, a.y, b.x, b.y, p.x, p.y) === 0 && boxesMeet(a, b, p, p)
}
