import type { Mesh2DGeometry, Mesh2DSource } from '../../../types/mesh2d'
import { Matrix2D } from '../../Matrix2D'
import { Mesh2DAdjacencyBuilder } from '../Mesh2DAdjacencyBuilder'
import { distToSegmentSq } from '../../segmentDistance'
import type { SelectionRegion } from '../../../selection/selectionGesture'
import { closedPolygonContains, polygonInRegion, regionContains, regionPolygon, segmentInRegion } from '../../../selection/regionGeometry'
import { MeshFaceTopology, meshEdgeKey, type MeshEditFace } from './MeshFaceTopology'
import { Mesh2DBoundaryRingExtractor } from '../Mesh2DBoundaryRingExtractor'
import { MeshSelectionRoutes, type MeshPathMode } from './MeshSelectionRoutes'
type Point = { x: number; y: number }
export type MeshComponentMode = 'point' | 'edge' | 'border' | 'face' | 'object'
const objectId = 'mesh-object'
type MeshBorder = { readonly id: string; readonly role: 'outer' | 'hole'; readonly edges: readonly string[]; readonly vertices: readonly number[] }

/** Immutable evaluated selection view for one validated fixed-topology mesh.
 * Connectivity uses the canonical adjacency builder; coordinates are world
 * composition pixels, so nonuniform parents do not distort hit tolerances.
 * Borrows geometry, owns derived points/edges, no scene/history/browser state. */
export class MeshComponentSelection {
  readonly points: readonly (Point & { id: string })[]
  readonly edges: readonly { id: string; a: number; b: number }[]
  readonly faces: readonly MeshEditFace[]
  private readonly boundaryVertexIds = new Set<string>()
  private bordersValue?: readonly MeshBorder[]
  private routesValue?: MeshSelectionRoutes
  constructor(private readonly geometry: Mesh2DGeometry, matrix: Matrix2D, legacySource?: Mesh2DSource) {
    this.points = geometry.topology.vertexIds.map((id, i) => ({ id,
      ...matrix.applyToPoint({ x: geometry.positions[i * 2], y: geometry.positions[i * 2 + 1] }) }))
    const topology = new MeshFaceTopology(geometry, legacySource)
    this.faces = topology.faces
    const adjacency = new Mesh2DAdjacencyBuilder().build(geometry.topology)
    for (const { vertices: [a, b] } of adjacency.boundaryEdges) {
      this.boundaryVertexIds.add(this.points[a].id)
      this.boundaryVertexIds.add(this.points[b].id)
    }
    this.edges = adjacency.edges.filter(edge => !topology.hiddenDiagonals.has(meshEdgeKey(...edge.vertices))).map(edge => ({
      id: JSON.stringify(edge.vertices.map(i => this.points[i].id)), a: edge.vertices[0], b: edge.vertices[1] }))
  }

  /** Admit vertices on a one-face edge, including holes. Geometry commands
   * separately validate the closed ring, corner angle and requested distance. */
  isBoundaryVertex(id: string): boolean {
    return this.boundaryVertexIds.has(id)
  }
  /** Nearest point/edge within world-pixel tolerance (last-item ties). Faces
   * use exact containment with first-face boundary ties, never radius expansion
   * into a hole or outside the material. Source records are not changed. */
  pick(mode: MeshComponentMode, point: Point, radius: number): string | null {
    if (mode === 'face' || mode === 'object') {
      const face = this.faces.find(face => closedPolygonContains(face.vertices.map(i => this.points[i]), point))
      return face ? mode === 'object' ? objectId : face.id : null
    }
    let found: string | null = null, distance = radius * radius
    if (mode === 'point') for (const candidate of this.points) {
      const d = (candidate.x - point.x) ** 2 + (candidate.y - point.y) ** 2
      if (d <= distance) { distance = d; found = candidate.id }
    }
    else for (const edge of mode === 'border' ? this.boundaryCandidates() : this.edges) {
      const a = this.points[edge.a], b = this.points[edge.b]
      const d = distToSegmentSq(point.x, point.y, a.x, a.y, b.x, b.y).dSq
      if (d <= distance) { distance = d; found = edge.id }
    }
    return found && mode === 'border' ? this.borders.find(border => border.edges.includes(found!))?.id ?? null : found
  }

  /** Stable identities for Select All and explicit region selection. */
  allIds(mode: MeshComponentMode): readonly string[] {
    if (mode === 'object') return this.faces.length ? [objectId] : []
    const components = mode === 'point' ? this.points : mode === 'edge' ? this.edges : mode === 'border' ? this.borders : this.faces
    return components.map(item => item.id)
  }

  /** Return the actual selected perimeter edges for Border tools. */
  selectedEdges(mode: MeshComponentMode, ids: readonly string[]): readonly string[] {
    if (mode === 'edge') return ids
    const selected = new Set(ids)
    return mode === 'border' ? this.borders.filter(border => selected.has(border.id)).flatMap(border => border.edges) : []
  }

  /** Resolve selected border identities to logical perimeter edges. */
  borderEdgeIds(ids: readonly string[]): readonly string[] { return this.selectedEdges('border', ids) }

  /** Return stable perimeter IDs, ordered logical edge IDs and outer/hole roles. */
  boundaries() {
    return this.borders.map(({ id, role, edges }) => ({ id, role, edges }))
  }

  /** Choose a path between selected logical edges or faces. */
  range(mode: 'edge' | 'face', from: string, to: string, kind: MeshPathMode) {
    const routes = this.routesValue ??= new MeshSelectionRoutes(this.edges, this.faces)
    return mode === 'edge' ? routes.edgeRange(from, to, kind) : routes.faceRange(from, to)
  }

  private get borders(): readonly MeshBorder[] {
    if (this.bordersValue) return this.bordersValue
    // Some imported meshes have no closed perimeter. Other component modes
    // remain usable while Border stays empty for those meshes.
    try {
      const rings = new Mesh2DBoundaryRingExtractor().extract(this.geometry)
      const byKey = new Map(this.edges.map(edge => [meshEdgeKey(edge.a, edge.b), edge.id]))
      this.bordersValue = rings.map(({ vertexIndices: vertices, role }) => ({
        id: 'border:' + JSON.stringify(vertices.map(i => this.points[i].id).sort()),
        role,
        edges: vertices.map((a, i) => byKey.get(meshEdgeKey(a, vertices[(i + 1) % vertices.length]))!),
        vertices,
      }))
    } catch { this.bordersValue = [] }
    return this.bordersValue
  }

  private boundaryCandidates() {
    const perimeter = new Set(this.borders.flatMap(border => border.edges))
    return this.edges.filter(edge => perimeter.has(edge.id))
  }
  /** Stable vertex IDs, unique even for edges sharing an endpoint. */
  vertices(mode: MeshComponentMode, ids: readonly string[]): string[] {
    const selected = new Set(ids)
    if (mode === 'point') return this.points.filter(point => selected.has(point.id)).map(point => point.id)
    if (mode === 'object') return selected.has(objectId) ? this.points.map(point => point.id) : []
    const indices = new Set(mode === 'face' ? this.faces.filter(face => selected.has(face.id)).flatMap(face => face.vertices)
      : mode === 'border' ? this.borders.filter(border => selected.has(border.id)).flatMap(border => border.vertices)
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
  /** Exact point/straight-edge/face region membership. Face crossing includes
   * regions entirely inside its polygon. Inside also checks concave lasso edge
   * intervals; shared distance predicates serve circle and paint brushes. */
  query(mode: MeshComponentMode, region: SelectionRegion, containment: 'inside' | 'touching'): Set<string> {
    if (mode === 'face' || mode === 'object') {
      const inRegion = (face: MeshEditFace) => polygonInRegion(face.vertices.map(i => this.points[i]), region, containment)
      if (mode === 'object') {
        const hit = containment === 'inside' ? this.faces.length > 0 && this.faces.every(inRegion) : this.faces.some(inRegion)
        return new Set(hit ? [objectId] : [])
      }
      return new Set(this.faces.filter(inRegion).map(face => face.id))
    }
    if (mode === 'point') return new Set(this.points.filter(point => regionContains(region, point)).map(point => point.id))
    const polygon = regionPolygon(region)
    const edges = new Set(this.edges.filter(edge => segmentInRegion(this.points[edge.a], this.points[edge.b], region, containment, polygon)).map(edge => edge.id))
    if (mode === 'border') return new Set(this.borders.filter(border =>
      containment === 'inside' ? border.edges.every(id => edges.has(id)) : border.edges.some(id => edges.has(id))).map(border => border.id))
    return edges
  }
}
