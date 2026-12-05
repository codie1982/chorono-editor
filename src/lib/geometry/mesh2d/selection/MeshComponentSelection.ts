import type { Mesh2DGeometry, Mesh2DSource } from '../../../types/mesh2d'
import { Matrix2D } from '../../Matrix2D'
import { Mesh2DAdjacencyBuilder } from '../Mesh2DAdjacencyBuilder'
import { Mesh2DBoundaryRingExtractor } from '../Mesh2DBoundaryRingExtractor'
import { distToSegmentSq } from '../../segmentDistance'
import type { SelectionRegion } from '../../../selection/selectionGesture'
import { closedPolygonContains, polygonInRegion, regionContains, regionPolygon, segmentInRegion } from '../../../selection/regionGeometry'
import { MeshFaceTopology, meshEdgeKey, type MeshEditFace } from './MeshFaceTopology'
type Point = { x: number; y: number }
type MeshEdge = { id: string; a: number; b: number }
type MeshBorder = { readonly id: string; readonly edges: readonly MeshEdge[]; readonly vertices: readonly number[] }
const objectId = 'mesh-object'
export type MeshComponentMode = 'point' | 'edge' | 'face' | 'border' | 'object'

/** Immutable evaluated selection view for one validated fixed-topology mesh.
 * Connectivity uses the canonical adjacency builder; coordinates are world
 * composition pixels, so nonuniform parents do not distort hit tolerances.
 * Borrows geometry and owns derived points, edges and lazy closed boundaries.
 * Border IDs are based on vertex IDs, independent of positions/winding. Object
 * mode has one selectable identity when there are faces. No selection is saved. */
export class MeshComponentSelection {
  readonly points: readonly (Point & { id: string })[]
  readonly edges: readonly MeshEdge[]
  readonly faces: readonly MeshEditFace[]
  private borderData?: { rings: readonly MeshBorder[]; byEdge: ReadonlyMap<string, string> }
  constructor(private readonly geometry: Mesh2DGeometry, matrix: Matrix2D, legacySource?: Mesh2DSource) {
    this.points = geometry.topology.vertexIds.map((id, i) => ({ id,
      ...matrix.applyToPoint({ x: geometry.positions[i * 2], y: geometry.positions[i * 2 + 1] }) }))
    const topology = new MeshFaceTopology(geometry, legacySource)
    this.faces = topology.faces
    this.edges = new Mesh2DAdjacencyBuilder().build(geometry.topology).edges.filter(edge => !topology.hiddenDiagonals.has(meshEdgeKey(...edge.vertices))).map(edge => ({
      id: JSON.stringify(edge.vertices.map(i => this.points[i].id)), a: edge.vertices[0], b: edge.vertices[1] }))
  }
  /** Nearest point/edge within world-pixel tolerance (last-item ties). Border
   * limits hits to closed perimeter edges and returns their containing ring.
   * Face/Object use exact material containment with first-face boundary ties. */
  pick(mode: MeshComponentMode, point: Point, radius: number): string | null {
    if (mode === 'face' || mode === 'object') {
      const face = this.faces.find(face => closedPolygonContains(face.vertices.map(i => this.points[i]), point))
      return face ? mode === 'object' ? objectId : face.id : null
    }
    const borders = mode === 'border' ? this.closedBorders : undefined
    let found: string | null = null, distance = radius * radius
    if (mode === 'point') for (const candidate of this.points) {
      const d = (candidate.x - point.x) ** 2 + (candidate.y - point.y) ** 2
      if (d <= distance) { distance = d; found = candidate.id }
    }
    else for (const edge of this.edges) {
      if (borders && !borders.byEdge.has(edge.id)) continue
      const a = this.points[edge.a], b = this.points[edge.b]
      const d = distToSegmentSq(point.x, point.y, a.x, a.y, b.x, b.y).dSq
      if (d <= distance) { distance = d; found = edge.id }
    }
    return found && borders ? borders.byEdge.get(found) ?? null : found
  }

  /** Stable identities in geometry order for selection of the active level. */
  allIds(mode: MeshComponentMode): readonly string[] {
    switch (mode) {
      case 'point': return this.points.map(point => point.id)
      case 'edge': return this.edges.map(edge => edge.id)
      case 'face': return this.faces.map(face => face.id)
      case 'border': return this.closedBorders.rings.map(border => border.id)
      case 'object': return this.faces.length ? [objectId] : []
    }
  }

  /** Logical edge IDs of selected rings for the viewport selection overlay. */
  borderEdgeIds(ids: readonly string[]): readonly string[] {
    if (!ids.length) return []
    const selected = new Set(ids)
    return this.closedBorders.rings.filter(border => selected.has(border.id))
      .flatMap(border => border.edges.map(edge => edge.id))
  }

  /** Use canonical outer/hole rings. Invalid or open boundaries leave Border
   * empty and keep the other component levels available for the same mesh. */
  private get closedBorders() {
    if (this.borderData) return this.borderData
    const byEdge = new Map<string, string>()
    let rings: MeshBorder[] = []
    try {
      const extracted = new Mesh2DBoundaryRingExtractor().extract(this.geometry)
      const edges = new Map(this.edges.map(edge => [meshEdgeKey(edge.a, edge.b), edge]))
      rings = extracted.map(({ vertexIndices: vertices }) => ({
        id: 'border:' + JSON.stringify(vertices.map(index => this.points[index].id).sort()),
        vertices,
        edges: vertices.map((a, index) => {
          const edge = edges.get(meshEdgeKey(a, vertices[(index + 1) % vertices.length]))
          if (!edge) throw new Error('A mesh boundary edge is missing from logical topology.')
          return edge
        }),
      }))
      for (const ring of rings) for (const edge of ring.edges) byEdge.set(edge.id, ring.id)
    } catch {
      // Boundary diagnostics are owned by the extractor and never affect other levels.
    }
    return this.borderData = { rings, byEdge }
  }

  /** Stable vertex IDs, unique even for edges sharing an endpoint. */
  vertices(mode: MeshComponentMode, ids: readonly string[]): string[] {
    if (!ids.length) return []
    const selected = new Set(ids)
    if (mode === 'point') return this.points.filter(point => selected.has(point.id)).map(point => point.id)
    if (mode === 'object') return selected.has(objectId) ? this.points.map(point => point.id) : []
    const indices = new Set(mode === 'face' ? this.faces.filter(face => selected.has(face.id)).flatMap(face => face.vertices)
      : mode === 'border' ? this.closedBorders.rings.filter(border => selected.has(border.id)).flatMap(border => border.vertices)
      : this.edges.filter(edge => selected.has(edge.id)).flatMap(edge => [edge.a, edge.b]))
    return this.points.filter((_, index) => indices.has(index)).map(point => point.id)
  }
  /** Bounds center in source-local pixels, used by native Rotate/Scale sessions. */
  pivot(ids: readonly string[]): Point | null {
    const wanted = new Set(ids), points = this.geometry.topology.vertexIds.flatMap((id, index) => wanted.has(id)
      ? [{ x: this.geometry.positions[index * 2], y: this.geometry.positions[index * 2 + 1] }] : [])
    if (!points.length) return null
    const bounds = points.reduce((box, p) => ({ x0: Math.min(box.x0, p.x), y0: Math.min(box.y0, p.y), x1: Math.max(box.x1, p.x), y1: Math.max(box.y1, p.y) }),
      { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })
    return { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2 }
  }
  /** Region membership using existing world-space predicates. Border tests the
   * segments of each ring, Object tests its faces. Inside requires all of a
   * component; touching requires any part. Holes remain empty material. */
  query(mode: MeshComponentMode, region: SelectionRegion, containment: 'inside' | 'touching'): Set<string> {
    if (mode === 'face' || mode === 'object') {
      const inRegion = (face: MeshEditFace) => polygonInRegion(face.vertices.map(i => this.points[i]), region, containment)
      if (mode === 'face') return new Set(this.faces.filter(inRegion).map(face => face.id))
      const hit = containment === 'inside' ? this.faces.length > 0 && this.faces.every(inRegion) : this.faces.some(inRegion)
      return new Set(hit ? [objectId] : [])
    }
    if (mode === 'point') return new Set(this.points.filter(point => regionContains(region, point)).map(point => point.id))
    const polygon = regionPolygon(region)
    const inRegion = (edge: MeshEdge) => segmentInRegion(this.points[edge.a], this.points[edge.b], region, containment, polygon)
    if (mode === 'border') return new Set(this.closedBorders.rings.filter(border =>
      containment === 'inside' ? border.edges.every(inRegion) : border.edges.some(inRegion)).map(border => border.id))
    return new Set(this.edges.filter(inRegion).map(edge => edge.id))
  }
}
