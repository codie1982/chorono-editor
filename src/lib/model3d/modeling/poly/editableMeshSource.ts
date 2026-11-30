import type { ModelVector } from '../../content/types'
import type { MeshFace, MeshSnapshot, MeshVertex } from './meshSnapshot'
import { meshConnectivity } from './meshConnectivity'
import { triangulateMesh } from './meshTriangulation'

/** Portable object-local metre source. Connectivity is independent of positions
 * and derived from face corners. Stable edge IDs preserve primitive selections.
 * Geometry/UV/normal revisions are separate for future editing commands. No
 * renderer state is retained. Instances own their source and share no mutation. */
export interface EditableMeshSource {
  readonly version: 1
  readonly topologyRevision: number
  readonly positionRevision: number
  readonly attributeRevision: number
  readonly vertices: readonly MeshVertex[]
  readonly faces: readonly MeshFace[]
  readonly edges: readonly { readonly id: string; readonly vertices: readonly [string, string] }[]
}

/** Freeze a detached evaluated local-metre mesh as portable base data. Drops
 * derived adjacency/generator fields; preserves vertex, face, corner and edge
 * IDs, positions and normal/UV payloads. Invalid geometry fails before return. */
export function meshSnapshotToEditableSource(mesh: MeshSnapshot): EditableMeshSource {
  const source: EditableMeshSource = { version: 1, topologyRevision: 0, positionRevision: 0, attributeRevision: 0,
    vertices: mesh.vertices.map(({ id, position }) => ({ id, position: { ...position } })), faces: structuredClone(mesh.faces),
    edges: mesh.edges.map(({ id, vertices }) => ({ id, vertices: [...vertices] })) }
  editableMeshSnapshot(source)
  return source
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const only = (value: object, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key))
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_:[\]",-]{1,160}$/.test(value)
const vector = (value: unknown): value is ModelVector => record(value) && only(value, ['x', 'y', 'z'])
  && ['x', 'y', 'z'].every(axis => typeof value[axis] === 'number' && Number.isFinite(value[axis]) && Math.abs(value[axis] as number) <= 1e5)

/** Validate portable JSON before building connectivity or allocating GPU data.
 * Admits 8192 vertices, 8192 faces, 32768 corners, 256 corners/face and a total
 * 2M face-pair validation workload. Holes, wire and non-manifold meshes are
 * rejected explicitly. Simple nonplanar quads use deterministic projected
 * triangulation for finite subdivision cages; other n-gons remain planar.
 * Returns a borrowed-source, immutable evaluated mesh. */
export function editableMeshSnapshot(source: EditableMeshSource): MeshSnapshot {
  if (!record(source) || !only(source, ['version', 'topologyRevision', 'positionRevision', 'attributeRevision', 'vertices', 'faces', 'edges'])
    || source.version !== 1 || !['topologyRevision', 'positionRevision', 'attributeRevision'].every(key => Number.isSafeInteger(source[key]) && Number(source[key]) >= 0)
    || !Array.isArray(source.vertices) || !source.vertices.length || source.vertices.length > 8192
    || !Array.isArray(source.faces) || !source.faces.length || source.faces.length > 8192
    || !Array.isArray(source.edges) || source.edges.length > 32768) throw new Error('Invalid or out-of-budget editable mesh source.')
  const vertices = new Set<string>(), faces = new Set<string>(), corners = new Set<string>(), edgeIds = new Set<string>()
  for (const vertex of source.vertices) {
    if (!record(vertex) || !only(vertex, ['id', 'position']) || !id(vertex.id) || vertices.has(vertex.id) || !vector(vertex.position)) throw new Error('Invalid editable vertex.')
    vertices.add(vertex.id)
  }
  const polygons = new Set<string>()
  let workload = 0
  for (const face of source.faces) {
    if (!record(face) || !only(face, ['id', 'outerHalfEdgeId', 'corners']) || !id(face.id) || faces.has(face.id)
      || !Array.isArray(face.corners) || face.corners.length < 3 || face.corners.length > 256
      || face.outerHalfEdgeId !== face.corners[0]?.halfEdgeId) throw new Error('Invalid editable face. Inner loops are unsupported.')
    faces.add(face.id)
    const members = new Set<string>()
    for (const corner of face.corners) {
      if (!record(corner) || !only(corner, ['halfEdgeId', 'vertexId', 'uv', 'normal']) || !id(corner.halfEdgeId) || corners.has(corner.halfEdgeId)
        || !id(corner.vertexId) || !vertices.has(corner.vertexId) || members.has(corner.vertexId) || !vector(corner.normal)
        || Math.abs(Math.hypot(corner.normal.x, corner.normal.y, corner.normal.z) - 1) > 1e-6
        || !Array.isArray(corner.uv) || corner.uv.length !== 2 || corner.uv.some(value => !Number.isFinite(value))) throw new Error('Invalid editable face corner.')
      members.add(corner.vertexId); corners.add(corner.halfEdgeId)
    }
    const polygon = JSON.stringify(Array.from(members).sort())
    if (polygons.has(polygon)) throw new Error('INVALID_TOPOLOGY: duplicate face.')
    polygons.add(polygon)
    workload += face.corners.length ** 2
  }
  if (corners.size > 32768 || workload > 2_000_000) throw new Error('Editable mesh exceeds the validation budget.')
  for (const edge of source.edges) {
    if (!record(edge) || !only(edge, ['id', 'vertices']) || !id(edge.id) || edgeIds.has(edge.id)
      || !Array.isArray(edge.vertices) || edge.vertices.length !== 2 || edge.vertices[0] === edge.vertices[1]
      || edge.vertices.some(value => !vertices.has(value))) throw new Error('Invalid editable edge.')
    edgeIds.add(edge.id)
  }
  const mesh = meshConnectivity(source.vertices, source.faces, source.edges.map(edge => ({ ...edge, halfEdgeIds: [] })))
  if (mesh.edges.length !== source.edges.length || mesh.edges.some(edge => !edgeIds.has(edge.id))) throw new Error('UNSUPPORTED: wire or missing editable edges.')
  triangulateMesh(mesh)
  return mesh
}
