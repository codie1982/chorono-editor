import {
  AmbientLight, BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide, EdgesGeometry, Group, InstancedMesh,
  Light, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, SkinnedMesh, Vector3,
  type Camera, type Material, type Object3D, type Scene,
} from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { UtilityViewportDisplay } from '../inspection/viewportDisplay'

const MAX_STATIC_EDGE_CORNERS = 150_000

interface EdgeOverlay {
  readonly source: BufferGeometry
  readonly node: LineSegments | Mesh
  readonly reservation?: ResourceReservation
}

/** Own neutral viewport materials, independent lighting and reusable edge
 * overlays for one composition. Draws borrow source meshes synchronously and
 * restore assignments and visibility even on errors. Only generated line
 * geometry is disposed here; pose geometry, skeletons and textures are borrowed. */
export class ModelViewportStyle {
  private readonly solid = new MeshLambertMaterial({ color: '#91a8bf', side: DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  private readonly wire = new MeshBasicMaterial({ color: '#83b3d8', wireframe: true, side: DoubleSide, depthWrite: false, toneMapped: false })
  private readonly hidden = new MeshBasicMaterial({ visible: false })
  private readonly lines = new LineBasicMaterial({ color: '#345572', depthWrite: false, toneMapped: false })
  private readonly wireLines = new LineBasicMaterial({ color: '#83b3d8', depthWrite: false, toneMapped: false })
  private readonly studio = new Group()
  private readonly key = new DirectionalLight(0xffffff, 2.1)
  private readonly overlays = new Map<Mesh, EdgeOverlay>()
  constructor() { this.studio.add(new AmbientLight(0xe0ebff, 1.08), this.key) }

  /** Draw the visible edit geometry. Native polygon edges use the evaluated
   * logical topology. Imported wireframe follows triangulation. Edged Faces
   * uses sharp or boundary edges for static imports, and borrows a second
   * deformable mesh for skinned, morphed or budget-limited triangle edges. */
  draw(scene: Scene, camera: Camera, roots: readonly Object3D[], mode: UtilityViewportDisplay,
    native: (mesh: Mesh) => MeshSnapshot | undefined, paint: () => void): void {
    const sources: Mesh[] = [], lights: Light[] = []
    const original = new Map<Mesh, Material | Material[]>(), attached: Object3D[] = []
    roots.forEach(root => root.traverseVisible(node => { if (node instanceof Mesh) sources.push(node) }))
    const wanted = new Set<Mesh>()
    try {
      scene.traverseVisible(node => { if (node instanceof Light) lights.push(node) })
      lights.forEach(light => { light.visible = false })
      this.key.position.copy(camera.getWorldDirection(new Vector3()).negate()).add(new Vector3(.35, .7, .15))
      scene.add(this.studio)
      for (const mesh of sources) {
        original.set(mesh, mesh.material)
        mesh.material = mode === 'wireframe' ? this.wire : this.solid
        if (mode === 'shaded') continue
        const topology = native(mesh)
        if (mode === 'wireframe' && !topology) continue
        const overlay = this.edgeOverlay(mesh, topology, mode === 'edged-faces')
        if (!overlay) continue
        wanted.add(mesh)
        if (overlay.node instanceof LineSegments) overlay.node.material = mode === 'wireframe' ? this.wireLines : this.lines
        else if (overlay.node instanceof InstancedMesh && mesh instanceof InstancedMesh) {
          overlay.node.count = mesh.count
          overlay.node.instanceMatrix = mesh.instanceMatrix
          overlay.node.morphTexture = mesh.morphTexture
        } else overlay.node.morphTargetInfluences?.splice(0, overlay.node.morphTargetInfluences.length, ...(mesh.morphTargetInfluences ?? []))
        if (mode === 'wireframe') mesh.material = this.hidden
        mesh.add(overlay.node)
        attached.push(overlay.node)
      }
      paint()
    } finally {
      attached.forEach(node => node.removeFromParent())
      original.forEach((material, mesh) => { mesh.material = material })
      lights.forEach(light => { light.visible = true })
      this.studio.removeFromParent()
      this.overlays.forEach((entry, mesh) => { if (!wanted.has(mesh)) this.release(mesh, entry) })
    }
  }

  /** Cache a line buffer under a managed lease or fall back to GPU triangles
   * on a borrowed mesh. One static edge is at most six Float32 coordinates. */
  private edgeOverlay(mesh: Mesh, native: MeshSnapshot | undefined, allowTriangleOverlay: boolean): EdgeOverlay | undefined {
    const source = mesh.geometry, existing = this.overlays.get(mesh)
    if (existing && existing.source === source && (existing.reservation || allowTriangleOverlay)) return existing
    if (existing) this.release(mesh, existing)
    const corners = source.index?.count ?? source.getAttribute('position')?.count ?? 0
    const canGenerate = native || corners > 0 && corners <= MAX_STATIC_EDGE_CORNERS
      && !(mesh instanceof SkinnedMesh || mesh instanceof InstancedMesh) && !mesh.morphTargetInfluences?.length
    const bytes = native ? native.edges.length * 24 : corners * 24
    const reservation = canGenerate && bytes ? editorResourceBudget.reserve('derived', bytes) : null
    let overlay: EdgeOverlay | undefined
    if (reservation) {
      try {
        const geometry = native ? nativeEdgeGeometry(native) : new EdgesGeometry(source)
        reservation.commit()
        overlay = { source, node: new LineSegments(geometry, this.lines), reservation }
      } catch (error) { reservation.release(); throw error }
    } else if (allowTriangleOverlay) {
      const node = mesh instanceof InstancedMesh ? new InstancedMesh(source, this.wire, 0) : mesh.clone(false)
      node.material = this.wire
      overlay = { source, node }
    }
    if (overlay) {
      overlay.node.matrixAutoUpdate = false
      overlay.node.matrix.identity()
      overlay.node.castShadow = false
      overlay.node.receiveShadow = false
      overlay.node.renderOrder = 1
      // Borrowed skin and morph bounds can lag the pose by one frame.
      overlay.node.frustumCulled = false
      this.overlays.set(mesh, overlay)
    }
    return overlay
  }

  /** Detach ephemeral objects and release only locally allocated buffers. */
  private release(mesh: Mesh, overlay: EdgeOverlay): void {
    overlay.node.removeFromParent()
    if (overlay.reservation) {
      overlay.node.geometry.dispose()
      overlay.reservation.release()
    }
    this.overlays.delete(mesh)
  }

  /** Terminate the style owner before the composition's source poses. */
  dispose(): void {
    this.overlays.forEach((entry, mesh) => this.release(mesh, entry))
    this.solid.dispose(); this.wire.dispose(); this.hidden.dispose(); this.lines.dispose(); this.wireLines.dispose()
  }
}

/** Pack one local-metre segment per logical edge, including UV seam edges once. */
function nativeEdgeGeometry(mesh: MeshSnapshot): BufferGeometry {
  const vertices = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const buffer = new Float32Array(mesh.edges.length * 6)
  let offset = 0
  for (const edge of mesh.edges) for (const id of edge.vertices) {
    const p = vertices.get(id)!
    buffer[offset++] = p.x
    buffer[offset++] = p.y
    buffer[offset++] = p.z
  }
  return new BufferGeometry().setAttribute('position', new BufferAttribute(buffer, 3))
}
