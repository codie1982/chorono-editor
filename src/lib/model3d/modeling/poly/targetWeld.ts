import type { PolyStage } from '../stack/polyStackSource'
import { meshConnectivity } from './meshConnectivity'
import { meshFaceAreaVector } from './meshTriangulation'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { assertMeshSelfIntersectionFree } from './extrudeCollision'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { retainPolyUvCorners } from './retainPolyUvCorners'
import type { MeshEdge, MeshFace } from './meshSnapshot'

/** V02 explicit Target Weld: source vertex maps to the unchanged target ID and
 * coordinate in object-local metres. Consecutive duplicate corners/edges and
 * collapsed triangles are removed within this atomic result. Opposite corners,
 * flipped/degenerate polygons, non-manifold fans and intersections reject.
 * Surviving UV corners stay separate (geometric weld is not UV weld); protected
 * removed pins/pack targets reject. Affected normals are rebuilt flat, slots of
 * removed faces are pruned, mask membership combines at the target. Same-ID is
 * identity. Input is immutable; IDs of unaffected entities remain unchanged. */
export function targetWeld(input: PolyStage, fromId: string, targetId: string): PolyStage {
  const source = input.mesh, from = source.vertices.find(vertex => vertex.id === fromId), target = source.vertices.find(vertex => vertex.id === targetId)
  if (!from || !target) throw new Error('Needs Rebind: Target Weld vertices are missing.')
  if (fromId === targetId) return input
  const remap = (id: string) => id === fromId ? targetId : id
  const positions = new Map(source.vertices.map(vertex => [vertex.id, vertex.position]))
  const epsilon = Math.max(1e-9, ...source.vertices.map(({ position: p }) => Math.hypot(p.x - target.position.x, p.y - target.position.y, p.z - target.position.z) * 1e-8))
  const faces: MeshFace[] = []
  for (const face of source.faces) {
    if (!face.corners.some(corner => corner.vertexId === fromId)) { faces.push(face); continue }
    const corners = face.corners.map(corner => ({ ...corner, vertexId: remap(corner.vertexId) }))
    for (let i = corners.length - 1; i >= 0 && corners.length > 1; i--) {
      const j = (i + 1) % corners.length
      if (corners[i].vertexId !== corners[j].vertexId) continue
      const remove = face.corners.find(corner => corner.halfEdgeId === corners[i].halfEdgeId)!.vertexId === fromId ? i : j
      corners.splice(remove, 1)
    }
    if (corners.length < 3) continue
    if (new Set(corners.map(corner => corner.vertexId)).size !== corners.length) throw new Error('Target Weld would fold a polygon across opposite corners.')
    const old = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!)), area = meshFaceAreaVector(corners.map(corner => positions.get(corner.vertexId)!))
    const length = Math.hypot(area.x, area.y, area.z), oldLength = Math.hypot(old.x, old.y, old.z)
    if (length <= epsilon ** 2 || old.x * area.x + old.y * area.y + old.z * area.z <= oldLength * length * 1e-8) throw new Error('Target Weld collapses or reverses a neighboring face.')
    const normal = { x: area.x / length, y: area.y / length, z: area.z / length }
    faces.push({ ...face, outerHalfEdgeId: corners[0].halfEdgeId, corners: corners.map(corner => ({ ...corner, normal })) })
  }
  if (!faces.length) throw new Error('Target Weld cannot remove the entire surface.')
  const used = new Set(faces.flatMap(face => face.corners.map(corner => corner.vertexId))), vertices = source.vertices.filter(vertex => vertex.id !== fromId && used.has(vertex.id))
  const retained = new Map<string, MeshEdge>()
  for (const edge of [...source.edges].sort((a, b) => Number(a.vertices.includes(fromId)) - Number(b.vertices.includes(fromId)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const pair = edge.vertices.map(remap) as [string, string], key = JSON.stringify([...pair].sort())
    if (pair[0] !== pair[1] && !retained.has(key)) retained.set(key, { ...edge, vertices: pair, halfEdgeIds: [] })
  }
  const mesh = { ...source, ...meshConnectivity(vertices, faces, Array.from(retained.values())) }
  meshSnapshotToEditableSource(mesh); assertMeshSelfIntersectionFree(mesh, epsilon, 'Target Weld')
  const uv = retainPolyUvCorners(input.uv, source, mesh, new Map([[fromId, targetId]]))
  assertPrimitiveUvSource(uv, mesh)
  const faceIds = new Set(faces.map(face => face.id))
  return { mesh, uv, faceSlots: Object.fromEntries(Object.entries(input.faceSlots).filter(([id]) => faceIds.has(id))),
    mask: input.mask === null ? null : Array.from(new Set(input.mask.map(remap).filter(id => used.has(id)))) }
}
