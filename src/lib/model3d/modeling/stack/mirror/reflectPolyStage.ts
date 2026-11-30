import type { PolyStage } from '../polyStackSource'
import { meshConnectivity } from '../../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../../poly/editableMeshSource'
import { assertPrimitiveUvSource } from '../../../uv/primitiveUvValidation'
import { mirroredIds } from '../mirroredIds'
import { duplicateUvSource } from '../duplicatedUvSource'
import type { MirrorAxis } from './mirrorSettings'

/** Append one reflected occurrence with reversed winding/custom normals.
 * Only a source boundary vertex and its own reflected counterpart may weld;
 * both snap to the plane within threshold. Unrelated close geometry never
 * enters a proximity search. UV corners remain independent across this seam.
 * Historical X stage namespaces/offset-only results are preserved exactly. */
export function reflectPolyStage(input: PolyStage, stageId: string, axis: MirrorAxis, offset: number, merge: boolean, threshold: number): PolyStage {
  const source = input.mesh
  if (source.vertices.length * 2 > 8192 || source.faces.length * 2 > 8192 || source.halfEdges.length * 2 > 32768
    || source.faces.reduce((sum, face) => sum + face.corners.length ** 2, 0) * 2 > 2_000_000) throw new Error('Mirror output exceeds the editable mesh budget.')
  const boundary = new Set(source.edges.filter(edge => edge.halfEdgeIds.length === 1).flatMap(edge => [...edge.vertices]))
  const welded = new Set(merge ? source.vertices.filter(v => boundary.has(v.id) && Math.abs(v.position[axis] - offset) <= threshold).map(v => v.id) : [])
  const vertexIds = new Map(mirroredIds(stageId, 'v', source.vertices.map(vertex => vertex.id)))
  for (const id of Array.from(welded)) vertexIds.set(id, id)
  const ids = { vertices: vertexIds, faces: mirroredIds(stageId, 'f', source.faces.map(face => face.id)),
    corners: mirroredIds(stageId, 'h', source.halfEdges.map(corner => corner.id)), edges: mirroredIds(stageId, 'e', source.edges.map(edge => edge.id)) }
  const vertices = [...source.vertices.map(v => welded.has(v.id) ? { ...v, position: { ...v.position, [axis]: offset } } : v),
    ...source.vertices.filter(v => !welded.has(v.id)).map(v => ({ id: ids.vertices.get(v.id)!, position: { ...v.position, [axis]: 2 * offset - v.position[axis] } }))]
  const faces = [...source.faces, ...source.faces.map(face => {
    const corners = face.corners.map(corner => ({ ...corner, vertexId: ids.vertices.get(corner.vertexId)!, halfEdgeId: ids.corners.get(corner.halfEdgeId)!,
      normal: { ...corner.normal, [axis]: -corner.normal[axis] } })).reverse()
    return { id: ids.faces.get(face.id)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
  })]
  const retained = [...source.edges, ...source.edges.filter(e => !e.vertices.every(id => welded.has(id))).map(edge => ({ id: ids.edges.get(edge.id)!,
    vertices: [ids.vertices.get(edge.vertices[0])!, ids.vertices.get(edge.vertices[1])!] as const, halfEdgeIds: [] }))]
  const mesh = { ...source, ...meshConnectivity(vertices, faces, retained) }
  meshSnapshotToEditableSource(mesh)
  const uv = duplicateUvSource(input.uv, source, ids, stageId)
  assertPrimitiveUvSource(uv, mesh)
  const faceSlots = { ...input.faceSlots }
  for (const [face, slot] of Object.entries(input.faceSlots)) faceSlots[ids.faces.get(face)!] = slot
  const mask = input.mask === null ? null : Array.from(new Set([...input.mask, ...input.mask.map(id => ids.vertices.get(id)!)]))
  return { mesh, uv, faceSlots, mask }
}
