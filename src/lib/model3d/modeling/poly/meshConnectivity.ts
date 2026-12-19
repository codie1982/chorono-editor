import type { MeshEdge, MeshFace, MeshHalfEdge, MeshSnapshot, MeshVertex } from './meshSnapshot'

/** Signals that a decoded surface cannot be represented by the editable
 * manifold profile. A renderable primitive can legitimately fail this test. */
export class MeshConnectivityError extends Error {}

/** Derive manifold connectivity from stable vertex/corner IDs in linear time.
 * Input remains untouched. Explicit edge IDs survive conversion; new edges use
 * their endpoint IDs. Rejects wire vertices, inconsistent winding, >2 incident
 * faces and disconnected vertex fans. Boundary vertices must form one chain.
 * Requires validated finite vertices and simple face loops with unique IDs.
 * This is the bounded manifold profile from Q1-A, in object-local metres. */
export function meshConnectivity(vertices: readonly MeshVertex[], faces: readonly MeshFace[], retainedEdges: readonly MeshEdge[] = [], newEdgeId?: (index: number) => string): MeshSnapshot {
  const key = (a: string, b: string) => JSON.stringify([a, b].sort())
  const retained = new Map(retainedEdges.map(edge => [key(...edge.vertices), edge.id]))
  const edges = new Map<string, { id: string; vertices: [string, string]; halfEdgeIds: string[] }>()
  const halves = new Map<string, MeshHalfEdge>()
  const outgoing = new Map<string, string[]>()
  for (const face of faces) face.corners.forEach((corner, index) => {
    const from = corner.vertexId, to = face.corners[(index + 1) % face.corners.length].vertexId
    const pair = key(from, to)
    let edge = edges.get(pair)
    if (!edge) { edge = { id: retained.get(pair) ?? newEdgeId?.(edges.size) ?? `edge:${pair}`, vertices: [from, to], halfEdgeIds: [] }; edges.set(pair, edge) }
    const twin = halves.get(edge.halfEdgeIds[0])
    if (edge.halfEdgeIds.length > 1) throw new MeshConnectivityError('NON_MANIFOLD: an edge has more than two incident faces.')
    if (twin && (twin.from !== to || twin.to !== from)) throw new MeshConnectivityError('INVALID_TOPOLOGY: inconsistent face winding.')
    const half: MeshHalfEdge = { id: corner.halfEdgeId, edgeId: edge.id, faceId: face.id, from, to,
      nextId: face.corners[(index + 1) % face.corners.length].halfEdgeId,
      prevId: face.corners[(index + face.corners.length - 1) % face.corners.length].halfEdgeId, twinId: twin?.id }
    halves.set(half.id, half)
    if (twin) halves.set(twin.id, { ...twin, twinId: half.id })
    edge.halfEdgeIds.push(half.id)
    const list = outgoing.get(from) ?? []
    list.push(half.id); outgoing.set(from, list)
  })
  for (const vertex of vertices) {
    const fan = outgoing.get(vertex.id)
    if (!fan?.length) throw new MeshConnectivityError('UNSUPPORTED: isolated vertices and wire edges require another editable profile.')
    const seen = new Set<string>(), pending = [fan[0]]
    let boundary = 0
    while (pending.length) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      const half = halves.get(id)!, previous = halves.get(half.prevId)!
      if (half.twinId) pending.push(halves.get(half.twinId)!.nextId)
      else boundary++
      if (previous.twinId) pending.push(previous.twinId)
      else boundary++
    }
    if (seen.size !== fan.length || boundary !== 0 && boundary !== 2) throw new MeshConnectivityError('NON_MANIFOLD: disconnected or branched vertex fan.')
  }
  return { vertices: vertices.map(vertex => ({ ...vertex, outgoingHalfEdgeId: outgoing.get(vertex.id)![0] })),
    faces, edges: Array.from(edges.values()), halfEdges: Array.from(halves.values()) }
}
