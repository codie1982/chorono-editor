import { Vector3 } from 'three'
import type { MeshFace, MeshSnapshot, MeshVertex } from '../../poly/meshSnapshot'
import { meshConnectivity } from '../../poly/meshConnectivity'
import { meshBoundaryLoops } from '../../poly/meshBoundaryLoops'
import { meshFaceAreaVector, triangulateMesh } from '../../poly/meshTriangulation'
import { generatedPolyIds } from '../generatedPolyIds'
import { shellOffsets } from '../shell/shellOffsets'

export interface BevelGeometry {
  readonly mesh: MeshSnapshot
  readonly parents: ReadonlyMap<string, string>
  readonly vertexParents: ReadonlyMap<string, string>
}

/** Rolling-ball bevel for closed, outward convex planar polyhedra. Width is
 * the circle radius in object-local metres. Incident offset-plane fits locate
 * each ball centre; spherical interpolation joins face contacts along edges.
 * One segment uses planar junction polygons; higher levels use radial triangle
 * fans. Every sharp logical edge is included, independent of an incoming mask.
 * Rejects coplanar edges, incompatible offset fits, concavity, short-edge
 * overlap and work beyond the editable/collision budget before publication.
 * IDs depend on stage/source roles and discrete segments, never width/storage.
 * Source is borrowed and immutable; returned buffers belong to this result. */
export function bevelGeometry(source: MeshSnapshot, width: number, segments: number, stageId: string): BevelGeometry {
  const c = source.halfEdges.length, e = source.edges.length, v = source.vertices.length
  const verticesCount = c + 2 * e * (segments - 1) + (segments > 1 ? v : 0)
  const faceCount = source.faces.length + e * segments + (segments > 1 ? 2 * e * segments : v)
  const triangleCount = c - 2 * source.faces.length + 2 * e * segments + (segments > 1 ? 2 * e * segments : c - 2 * v)
  if (verticesCount > 8192 || faceCount > 8192 || c * 2 + 10 * e * segments > 32768 || triangleCount * (triangleCount - 1) / 2 > 2_000_000
    || source.faces.length * v > 2_000_000) throw new Error('Bevel exceeds the editable mesh or collision budget.')
  if (source.edges.some(edge => edge.halfEdgeIds.length !== 2)) throw new Error('Bevel requires a closed convex manifold. Close open boundaries first.')
  triangulateMesh(source, { planarOnly: true })
  const positions = new Map(source.vertices.map(vertex => [vertex.id, new Vector3(vertex.position.x, vertex.position.y, vertex.position.z)]))
  const normals = new Map(source.faces.map(face => {
    const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))
    return [face.id, new Vector3(area.x, area.y, area.z).normalize()]
  }))
  const diameter = Math.max(...source.vertices.map(vertex => positions.get(vertex.id)!.distanceTo(positions.get(source.vertices[0].id)!)))
  const epsilon = Math.max(1e-9, diameter * 1e-8)
  for (const face of source.faces) {
    const origin = positions.get(face.corners[0].vertexId)!, n = normals.get(face.id)!
    for (const point of Array.from(positions.values())) if (point.clone().sub(origin).dot(n) > epsilon) throw new Error('Bevel first profile requires an outward convex polyhedron.')
  }
  const offsets = shellOffsets(source, 'even', 20)
  const centres = new Map(source.vertices.map(vertex => {
    const d = offsets.get(vertex.id)!
    return [vertex.id, positions.get(vertex.id)!.clone().addScaledVector(new Vector3(d.x, d.y, d.z), -width)]
  }))
  for (const face of source.faces) for (const corner of face.corners) {
    const d = offsets.get(corner.vertexId)!
    if (Math.abs(normals.get(face.id)!.dot(new Vector3(d.x, d.y, d.z)) - 1) > 1e-7) throw new Error('Bevel corner has no compatible rolling-ball miter.')
  }
  const halves = new Map(source.halfEdges.map(half => [half.id, half]))
  const edges = [...source.edges].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const roles = [...source.halfEdges.map(half => `contact:${half.id}`), ...edges.flatMap(edge => edge.vertices.flatMap(id => Array.from({ length: segments - 1 }, (_, i) => `arc:${edge.id}:${id}:${i + 1}`))),
    ...(segments > 1 ? source.vertices.map(vertex => `cap:${vertex.id}`) : [])]
  const allocate = (prefix: string, names: readonly string[], reserved: readonly string[] = []) => generatedPolyIds('poly-bevel-ids-v1', stageId, prefix, names, reserved)
  const vertexIds = allocate('v', roles, source.vertices.map(vertex => vertex.id)), vertexParents = new Map<string, string>()
  const vertices: MeshVertex[] = [], faces: MeshFace[] = [], parents = new Map<string, string>()
  const vertex = (role: string, point: Vector3, parent: string) => {
    const id = vertexIds.get(role)!; vertices.push({ id, position: { x: point.x, y: point.y, z: point.z } }); vertexParents.set(id, parent); return id
  }
  for (const face of source.faces) {
    const n = normals.get(face.id)!
    const corners = face.corners.map(corner => ({ ...corner, normal: { x: n.x, y: n.y, z: n.z },
      vertexId: vertex(`contact:${corner.halfEdgeId}`, centres.get(corner.vertexId)!.clone().addScaledVector(n, width), corner.vertexId) }))
    faces.push({ ...face, corners }); parents.set(face.id, face.id)
  }
  const stripRoles = edges.flatMap(edge => Array.from({ length: segments }, (_, i) => `strip:${edge.id}:${i}`))
  const capRoles = source.vertices.flatMap(vertex => segments === 1 ? [`cap:${vertex.id}`] : source.halfEdges.filter(half => half.from === vertex.id).flatMap(half => Array.from({ length: segments }, (_, i) => `cap:${vertex.id}:${half.edgeId}:${i}`)))
  const faceIds = allocate('f', [...stripRoles, ...capRoles], source.faces.map(face => face.id))
  const cornerIds = allocate('h', [...stripRoles.flatMap(role => [0, 1, 2, 3].map(i => `${role}:${i}`)), ...capRoles.flatMap(role => Array.from({ length: segments === 1 ? source.halfEdges.filter(half => half.from === role.slice(4)).length : 3 }, (_, i) => `${role}:${i}`))], source.halfEdges.map(half => half.id))
  const append = (role: string, members: readonly string[], normalAt: (id: string) => Vector3, uvAt: (i: number) => readonly [number, number], parent: string) => {
    const corners = members.map((vertexId, i) => { const n = normalAt(vertexId); return { vertexId, halfEdgeId: cornerIds.get(`${role}:${i}`)!, uv: uvAt(i), normal: { x: n.x, y: n.y, z: n.z } } })
    const id = faceIds.get(role)!; faces.push({ id, outerHalfEdgeId: corners[0].halfEdgeId, corners }); parents.set(id, parent)
  }
  const contact = (faceId: string, parent: string) => vertexIds.get(`contact:${source.faces.find(face => face.id === faceId)!.corners.find(corner => corner.vertexId === parent)!.halfEdgeId}`)!
  const capEdgeRoles = new Map<string, string>()
  for (const edge of edges) {
    const half = halves.get([...edge.halfEdgeIds].sort()[0])!, twin = halves.get(half.twinId!)!, n0 = normals.get(half.faceId)!, n1 = normals.get(twin.faceId)!
    const dot = Math.max(-1, Math.min(1, n0.dot(n1))), angle = Math.acos(dot)
    if (dot > 1 - 1e-10 || dot < -1 + 1e-10) throw new Error('Bevel needs sharp convex edges. Dissolve coplanar edges first.')
    const a = positions.get(half.from)!, b = positions.get(half.to)!, delta = b.clone().sub(a)
    if (centres.get(half.to)!.clone().sub(centres.get(half.from)!).dot(delta) <= epsilon * delta.length()) throw new Error('Bevel width overlaps a neighboring corner. Reduce Width.')
    const sample = (j: number) => n0.clone().multiplyScalar(Math.sin((1 - j / segments) * angle) / Math.sin(angle)).addScaledVector(n1, Math.sin(j / segments * angle) / Math.sin(angle))
    const rows = Array.from({ length: segments + 1 }, (_, j) => [half.from, half.to].map(parent => j === 0 ? contact(half.faceId, parent) : j === segments ? contact(twin.faceId, parent)
      : vertex(`arc:${edge.id}:${parent}:${j}`, centres.get(parent)!.clone().addScaledVector(sample(j), width), parent)))
    for (let j = 0; j < segments; j++) {
      const role = `strip:${edge.id}:${j}`, members = [rows[j][1], rows[j][0], rows[j + 1][0], rows[j + 1][1]]
      const radial = (id: string) => { const p = vertices.find(value => value.id === id)!.position; return new Vector3(p.x, p.y, p.z).sub(centres.get(vertexParents.get(id)!)!).normalize() }
      append(role, members, segments === 1 ? () => n0.clone().add(n1).normalize() : radial, i => [[1, j / segments], [0, j / segments], [0, (j + 1) / segments], [1, (j + 1) / segments]][i] as [number, number], half.faceId)
      for (const endpoint of [0, 1]) capEdgeRoles.set(JSON.stringify([rows[j][endpoint], rows[j + 1][endpoint]].sort()), `cap:${[half.from, half.to][endpoint]}:${edge.id}:${j}`)
    }
  }
  const partial = meshConnectivity(vertices, faces), loops = meshBoundaryLoops(partial)
  for (const loop of loops) {
    const members = loop.map(half => half.from).reverse(), parent = vertexParents.get(members[0])!
    if (members.some(id => vertexParents.get(id) !== parent)) throw new Error('Bevel junction boundary is inconsistent.')
    const offset = offsets.get(parent)!, n = new Vector3(offset.x, offset.y, offset.z).normalize()
    const materialParent = source.halfEdges.filter(half => half.from === parent).map(half => half.faceId).sort()[0]
    if (segments === 1) append(`cap:${parent}`, members, () => n, i => [.5 + .5 * Math.cos(i * 2 * Math.PI / members.length), .5 + .5 * Math.sin(i * 2 * Math.PI / members.length)], materialParent)
    else {
      const middle = vertex(`cap:${parent}`, centres.get(parent)!.clone().addScaledVector(n, width), parent)
      members.forEach((a, i) => {
        const b = members[(i + 1) % members.length], role = capEdgeRoles.get(JSON.stringify([a, b].sort()))!
        append(role, [a, b, middle], id => { const p = vertices.find(value => value.id === id)!.position; return new Vector3(p.x, p.y, p.z).sub(centres.get(parent)!).normalize() },
          j => j === 2 ? [.5, .5] : [.5 + .5 * Math.cos((i + j) * 2 * Math.PI / members.length), .5 + .5 * Math.sin((i + j) * 2 * Math.PI / members.length)], materialParent)
      })
    }
  }
  return { mesh: { ...source, ...meshConnectivity(vertices, faces) }, parents, vertexParents }
}
