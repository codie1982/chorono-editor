import { Mesh, OrthographicCamera, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import type { MeshSnapshot } from './meshSnapshot'
import type { PolyProjection, PolySelectionMode, PolyScreenPoint } from './editSelection'
import { triangulateMesh } from './meshTriangulation'
import { polygonInRegion, regionContains, regionPolygon, segmentInRegion } from '../../../selection/regionGeometry'
import type { SelectionContainMode } from '../../../selection/canvasShapes'
import type { SelectionRegion } from '../../../selection/selectionGesture'

type Camera = PerspectiveCamera | OrthographicCamera

/** Selection adapter borrowing the renderer's mesh and camera. Owns plain
 * derived CPU positions/triangles for this query, with no GPU allocations.
 * Logical components use CSS-pixel radii and surface occlusion. X-ray permits
 * hidden components. All hit results retain source face and corner identity. */
export class PrimitivePolyView {
  private readonly worldPositions: Map<string, Vector3>
  private readonly triangles: { faceId: string; points: [Vector3, Vector3, Vector3] }[]

  constructor(private readonly mesh: Mesh, private readonly camera: Camera, private readonly topology: MeshSnapshot,
    private readonly width: number, private readonly height: number, private readonly xray = false) {
    mesh.updateWorldMatrix(true, false)
    this.worldPositions = new Map(topology.vertices.map(vertex => [vertex.id,
      mesh.localToWorld(new Vector3(vertex.position.x, vertex.position.y, vertex.position.z))]))
    const triangles = triangulateMesh(topology)
    this.triangles = triangles.map(triangle => ({ faceId: triangle.faceId,
      points: triangle.corners.map(corner => this.worldPositions.get(corner.vertexId)!) as [Vector3, Vector3, Vector3] }))
  }

  /** Project local-metre source components to CSS pixels. Visibility includes
   * camera clipping and occlusion by all faces of this editable mesh. */
  project(midpoints = false): PolyProjection {
    const vertices: Record<string, PolyScreenPoint> = {}
    const visibleVertices: string[] = []
    for (const [id, world] of Array.from(this.worldPositions)) {
      const point = world.clone().project(this.camera)
      vertices[id] = { x: (point.x + 1) * this.width / 2, y: (1 - point.y) * this.height / 2, depth: point.z }
      if (point.z >= -1 && point.z <= 1 && (this.xray || this.visible(world))) visibleVertices.push(id)
    }
    const visibleFaces = new Set<string>()
    for (const triangle of this.triangles) {
      const [a, b, c] = triangle.points
      const normal = b.clone().sub(a).cross(c.clone().sub(a))
      const toward = this.camera instanceof OrthographicCamera ? this.camera.getWorldDirection(new Vector3()).negate()
        : this.camera.getWorldPosition(new Vector3()).sub(a)
      if (this.xray || normal.dot(toward) > 0 || this.topology.faces.length === 1) visibleFaces.add(triangle.faceId)
    }
    const visibleMidpoints: Record<string, PolyScreenPoint> = {}
    if (midpoints) for (const edge of this.topology.edges) {
      const world = this.worldPositions.get(edge.vertices[0])!.clone().add(this.worldPositions.get(edge.vertices[1])!).multiplyScalar(.5), p = world.clone().project(this.camera)
      if (p.z >= -1 && p.z <= 1 && (this.xray || this.visible(world))) visibleMidpoints[edge.id] = { x: (p.x + 1) * this.width / 2, y: (1 - p.y) * this.height / 2, depth: p.z }
    }
    return { vertices, visibleFaces: Array.from(visibleFaces), visibleVertices, ...(midpoints && { visibleMidpoints }) }
  }

  /** Pick the nearest logical face by ray, or a vertex/edge within 10/9 CSS
   * pixels. Camera clipping and surface depth are checked before acceptance.
   * Render diagonals never enter the candidate edge list. */
  pick(mode: PolySelectionMode, x: number, y: number, candidates?: ReadonlySet<string>): string | null {
    const projection = this.project()
    if (mode === 'vertex') {
      let best = 10, result: string | null = null
      for (const id of projection.visibleVertices ?? []) {
        const p = projection.vertices[id], distance = Math.hypot(p.x - x, p.y - y)
        if (distance < best) { best = distance; result = id }
      }
      return result
    }
    if (mode === 'edge' || mode === 'border') {
      let best = 9, result: string | null = null
      for (const edge of this.topology.edges) {
        if (candidates && !candidates.has(edge.id) || mode === 'border' && edge.halfEdgeIds.length !== 1) continue
        const a = projection.vertices[edge.vertices[0]], b = projection.vertices[edge.vertices[1]]
        if (a.depth < -1 || a.depth > 1 || b.depth < -1 || b.depth > 1) continue
        const point = closestScreenPoint(x, y, a, b), distance = Math.hypot(point.x - x, point.y - y)
        if (distance >= best) continue
        const world = new Vector3()
        this.ray(point.x, point.y).ray.distanceSqToSegment(this.worldPositions.get(edge.vertices[0])!, this.worldPositions.get(edge.vertices[1])!, undefined, world)
        if (this.xray || this.visible(world)) { best = distance; result = edge.id }
      }
      return result
    }
    return this.nearest(this.ray(x, y))?.faceId ?? null
  }

  /** Return authored components matching a CSS-pixel region. X-ray bypasses
   * surface occlusion while preserving camera depth limits. Visible edges and
   * faces use endpoint/midpoint and corner/triangle-centre depth probes,
   * respectively. Border/element expansion belongs to logical selection. */
  selectRegion(mode: PolySelectionMode, region: SelectionRegion, containment: SelectionContainMode): string[] {
    if (mode === 'object' || region.kind === 'lasso' && region.points.length < 3) return []
    const projection = this.project(), screen = projection.vertices
    if (mode === 'vertex') return (projection.visibleVertices ?? []).filter(id => regionContains(region, screen[id]))
    const withinClip = (point: PolyScreenPoint) => point.depth >= -1 && point.depth <= 1
    if (mode === 'edge' || mode === 'border') {
      const boundary = regionPolygon(region), visible = new Set(projection.visibleVertices)
      return this.topology.edges.filter(edge => {
        if (mode === 'border' && edge.halfEdgeIds.length !== 1) return false
        const [a, b] = edge.vertices
        if (!withinClip(screen[a]) || !withinClip(screen[b]) || !segmentInRegion(screen[a], screen[b], region, containment, boundary)) return false
        return this.xray || visible.has(a) || visible.has(b)
          || this.visible(this.worldPositions.get(a)!.clone().lerp(this.worldPositions.get(b)!, .5))
      }).map(edge => edge.id)
    }
    const visibleFaces = new Set(projection.visibleFaces), visibleVertices = new Set(projection.visibleVertices)
    const included = this.topology.faces.filter(face => {
      const points = face.corners.map(corner => screen[corner.vertexId])
      return visibleFaces.has(face.id) && points.every(withinClip) && polygonInRegion(points, region, containment)
    })
    if (this.xray) return included.map(face => face.id)
    const candidateIds = new Set(included.map(face => face.id)), centers = new Set<string>()
    for (const triangle of this.triangles) {
      if (!candidateIds.has(triangle.faceId) || centers.has(triangle.faceId)) continue
      const [a, b, c] = triangle.points
      if (this.visible(a.clone().add(b).add(c).multiplyScalar(1 / 3))) centers.add(triangle.faceId)
    }
    return included.filter(face => centers.has(face.id) || face.corners.some(corner => visibleVertices.has(corner.vertexId))).map(face => face.id)
  }

  /** Build one world ray with clip distances supplied by the actual camera. */
  private ray(x: number, y: number): Raycaster {
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2(x / this.width * 2 - 1, 1 - y / this.height * 2), this.camera)
    return ray
  }

  /** CPU reference intersection for bounded Q1 meshes. A future BVH can
   * replace this search without changing logical IDs or visibility semantics. */
  private nearest(ray: Raycaster): { faceId: string; distance: number } | undefined {
    let nearest: { faceId: string; distance: number } | undefined
    for (const triangle of this.triangles) {
      const hit = ray.ray.intersectTriangle(...triangle.points, false, new Vector3())
      if (!hit) continue
      const depth = hit.clone().project(this.camera).z
      if (depth < -1 || depth > 1) continue
      const distance = ray.ray.origin.distanceTo(hit)
      if (!nearest || distance < nearest.distance) nearest = { faceId: triangle.faceId, distance }
    }
    return nearest
  }

  /** Accept a component on the first surface, with scale-relative metre slack. */
  private visible(world: Vector3): boolean {
    const point = world.clone().project(this.camera)
    const ray = this.ray((point.x + 1) * this.width / 2, (1 - point.y) * this.height / 2)
    const hit = this.nearest(ray), distance = ray.ray.origin.distanceTo(world)
    return !hit || hit.distance >= distance - Math.max(1e-8, distance * 1e-7)
  }
}

/** Closest CSS-pixel point on a finite segment, including collapsed endpoints. */
function closestScreenPoint(x: number, y: number, a: PolyScreenPoint, b: PolyScreenPoint): { x: number; y: number } {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length)) : 0
  return { x: a.x + t * dx, y: a.y + t * dy }
}
