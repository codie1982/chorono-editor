import type { PolyStage } from '../stack/polyStackSource'
import { meshConnectivity } from './meshConnectivity'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { retainPolyUvCorners } from './retainPolyUvCorners'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { uvEdgeId } from '../../uv/uvTopology'

/** E02 dissolve one interior edge between two coplanar faces into one simple
 * polygon. The lexically first face ID survives; outer corner/vertex/edge IDs
 * remain. Rejects boundary/noncoplanar/multiple-shared-edge regions, holes,
 * non-simple or >256-corner results and UV/seam/cut/material/custom-normal
 * discontinuities. Removed authored pin/pack targets are protected by the UV
 * converter. No automatic attribute averaging or hidden geometry deletion.
 * Input borrowed in local metres; returns an atomic detached source stage. */
export function dissolveEdge(input: PolyStage, edgeId: string): PolyStage {
  const source = input.mesh, edge = source.edges.find(edge => edge.id === edgeId)
  if (!edge || edge.halfEdgeIds.length !== 2) throw new Error('Dissolve requires one interior edge between two faces.')
  const halves = new Map(source.halfEdges.map(half => [half.id, half])), [a, b] = edge.halfEdgeIds.map(id => halves.get(id)!)
  const left = source.faces.find(face => face.id === a.faceId)!, right = source.faces.find(face => face.id === b.faceId)!
  if (left.corners.length + right.corners.length - 2 > 256) throw new Error('Dissolve exceeds the polygon corner budget.')
  if ((input.faceSlots[left.id] ?? 'base') !== (input.faceSlots[right.id] ?? 'base')) throw new Error('Dissolve would remove a material boundary.')
  const pairFaces = new Set([left.id, right.id])
  const shared = source.edges.filter(edge => edge.halfEdgeIds.length === 2 && edge.halfEdgeIds.every(id => pairFaces.has(halves.get(id)!.faceId)))
  if (shared.length !== 1) throw new Error('Dissolve requires exactly one shared edge and no inner loop.')
  triangulateMesh({ ...source, faces: [left, right] }, { planarOnly: true })
  const positions = new Map(source.vertices.map(vertex => [vertex.id, vertex.position])), points = left.corners.map(corner => positions.get(corner.vertexId)!), area = meshFaceAreaVector(points), length = Math.hypot(area.x, area.y, area.z)
  const n = { x: area.x / length, y: area.y / length, z: area.z / length }, p = points[0]
  const epsilon = Math.max(1e-9, ...right.corners.map(corner => { const q = positions.get(corner.vertexId)!; return Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) * 1e-8 }))
  for (const corner of right.corners) { const q = positions.get(corner.vertexId)!; if (Math.abs((q.x - p.x) * n.x + (q.y - p.y) * n.y + (q.z - p.z) * n.z) > epsilon) throw new Error('Dissolve requires coplanar faces.') }
  for (const channel of input.uv.channels) {
    if ([...(channel.seams ?? []), ...(channel.cuts ?? [])].includes(uvEdgeId(...edge.vertices))) throw new Error('Dissolve would remove an authored UV seam/cut.')
    if ((channel.winding?.[left.id] ?? 1) !== (channel.winding?.[right.id] ?? 1)) throw new Error('Dissolve would remove a UV winding boundary.')
    for (const vertexId of edge.vertices) {
      const ca = left.corners.find(corner => corner.vertexId === vertexId)!, cb = right.corners.find(corner => corner.vertexId === vertexId)!
      const u = channel.points[channel.corners[ca.halfEdgeId]], v = channel.points[channel.corners[cb.halfEdgeId]]
      if (Math.hypot(u[0] - v[0], u[1] - v[1]) > 1e-8 || Math.hypot(ca.normal.x - cb.normal.x, ca.normal.y - cb.normal.y, ca.normal.z - cb.normal.z) > 1e-6) throw new Error('Dissolve would remove a UV/custom-normal discontinuity.')
    }
  }
  const outer = [left, right].flatMap(face => face.corners).filter(corner => !edge.halfEdgeIds.includes(corner.halfEdgeId))
  const outgoing = new Map(outer.map(corner => [corner.vertexId, corner]))
  if (outgoing.size !== outer.length) throw new Error('Dissolve would produce a repeated boundary vertex.')
  const corners = [], start = [...outer].sort((a, b) => a.halfEdgeId < b.halfEdgeId ? -1 : 1)[0]
  let current = start
  do {
    corners.push(current)
    const next = outgoing.get(halves.get(current.halfEdgeId)!.to)
    if (!next || corners.length > outer.length) throw new Error('Dissolve boundary is not one closed loop.')
    current = next
  } while (current !== start)
  if (corners.length !== outer.length) throw new Error('Dissolve cannot produce a face with holes.')
  const id = [left.id, right.id].sort()[0], face = { id, outerHalfEdgeId: corners[0].halfEdgeId, corners }
  const faces = source.faces.filter(value => !pairFaces.has(value.id)); faces.push(face)
  const mesh = { ...source, ...meshConnectivity(source.vertices, faces, source.edges.filter(value => value.id !== edgeId)) }
  meshSnapshotToEditableSource(mesh)
  const uv = retainPolyUvCorners(input.uv, source, mesh); assertPrimitiveUvSource(uv, mesh)
  const faceSlots = Object.fromEntries(Object.entries(input.faceSlots).filter(([face]) => !pairFaces.has(face) || face === id))
  return { ...input, mesh, uv, faceSlots }
}
