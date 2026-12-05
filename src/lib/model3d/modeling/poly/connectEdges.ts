import { Vector3 } from 'three'
import type { PolyStage } from '../stack/polyStackSource'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { meshConnectivity } from './meshConnectivity'
import type { MeshCorner, MeshEdge, MeshFace } from './meshSnapshot'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { splitEdgeUvSource, type EdgeSplitCorner } from './splitEdgeUvSource'
import { edgeConnectTargets } from './edgeConnectTargets'
import { connectEdgeStrips } from './connectEdgeStrips'

/** Check strictly convex turns in the plane already validated by the mesh
 * triangulator. Interpolation uses local metres and requires a nonzero turn
 * at each corner, with an area tolerance derived from adjacent lengths. */
function assertConvexQuad(face: MeshFace, positions: ReadonlyMap<string, Vector3>): void {
  const points = face.corners.map(corner => positions.get(corner.vertexId)!)
  const area = meshFaceAreaVector(points), normal = new Vector3(area.x, area.y, area.z).normalize()
  const tolerance = Math.max(1e-9, ...points.map(point => points[0].distanceTo(point) * 1e-8))
  if (points.some((a, i) => {
    const b = points[(i + 1) % 4], c = points[(i + 2) % 4]
    return b.clone().sub(a).cross(c.clone().sub(b)).dot(normal) <= tolerance ** 2
  })) throw new Error(`Connect requires a convex quad at face ${face.id}.`)
}

/** E01 Connect in object-local metres. Split each selected edge exactly once
 * at t=0.5 and insert one segment per matched planar convex quad. Both sides
 * of an incident edge use the same vertex, with independent corner data.
 * Each retained face keeps its first half-edge, winding, slot and input ID.
 * This stages a detached result. Ambiguous cuts, invalid neighbours, UV
 * constraints and editable mesh budgets reject the whole operation. */
export function connectEdges(input: PolyStage, ids: readonly string[], operationId: string, count = 1): PolyStage {
  const source = input.mesh, targets = edgeConnectTargets(source, ids)
  if (!targets) throw new Error('Connect needs opposite quad edges or an edge ring without crossing cuts.')
  const { edges, edgeByHalf, cuts } = targets
  if (source.vertices.length + edges.length * count > 8192 || source.faces.length + cuts.length * count > 8192
    || source.halfEdges.length + (edgeByHalf.size + cuts.length * 2) * count > 32768) {
    throw new Error('Connect output exceeds the editable mesh budget.')
  }
  triangulateMesh({ ...source, faces: cuts.map(({ face }) => face) }, { planarOnly: true })
  const positions = new Map(source.vertices.map(({ id, position }) => [id, new Vector3(position.x, position.y, position.z)]))
  cuts.forEach(({ face }) => assertConvexQuad(face, positions))

  if (count > 1) return connectEdgeStrips(input, targets, positions, count, operationId)

  const allocate = (prefix: string, roles: readonly string[], reserved: readonly string[]) =>
    generatedPolyIds('poly-connect-edge-v1', operationId, prefix, roles, reserved)
  const vertexIds = allocate('v', edges.map(edge => edge.id), source.vertices.map(vertex => vertex.id))
  const duplicateRole = (halfId: string) => `child:${halfId}`
  const cutsByFace = new Map(cuts.map(({ face, corners }) => [face.id, corners]))
  const cornerIds = allocate('h', [...Array.from(edgeByHalf.keys()), ...cuts.flatMap(({ corners }) =>
    corners.map(corner => duplicateRole(corner.halfEdgeId)))], source.halfEdges.map(half => half.id))
  const childIds = allocate('f', cuts.map(({ face }) => face.id), source.faces.map(face => face.id))
  const vertices = edges.map(edge => {
    const point = positions.get(edge.vertices[0])!.clone().lerp(positions.get(edge.vertices[1])!, .5)
    return { id: vertexIds.get(edge.id)!, position: { x: point.x, y: point.y, z: point.z } }
  })
  const samples = new Map<string, EdgeSplitCorner>()
  const parents = new Map<string, string>()
  const faces = source.faces.flatMap(face => {
    if (!face.corners.some(corner => edgeByHalf.has(corner.halfEdgeId))) return [face]
    const loop = face.corners.flatMap((corner, i) => {
      const edgeId = edgeByHalf.get(corner.halfEdgeId)
      if (!edgeId) return [corner]
      const next = face.corners[(i + 1) % face.corners.length], id = cornerIds.get(corner.halfEdgeId)!
      const normal = new Vector3(corner.normal.x, corner.normal.y, corner.normal.z).lerp(next.normal, .5)
      if (normal.lengthSq() < 1e-20) normal.copy(corner.normal)
      normal.normalize()
      samples.set(id, { id, a: corner.halfEdgeId, b: next.halfEdgeId, t: .5, edgeId })
      const midpoint: MeshCorner = { halfEdgeId: id, vertexId: vertexIds.get(edgeId)!,
        uv: [(corner.uv[0] + next.uv[0]) / 2, (corner.uv[1] + next.uv[1]) / 2], normal: { x: normal.x, y: normal.y, z: normal.z } }
      return [corner, midpoint]
    })
    const faceCuts = cutsByFace.get(face.id)
    if (!faceCuts) return [{ ...face, corners: loop }]
    const cutIds = new Set(faceCuts.map(corner => cornerIds.get(corner.halfEdgeId)!))
    const [a, b] = loop.flatMap((corner, i) => cutIds.has(corner.halfEdgeId) ? [i] : [])
    const first = loop.slice(a, b + 1), second = [...loop.slice(b), ...loop.slice(0, a + 1)]
    const outer = second.findIndex(corner => corner.halfEdgeId === face.outerHalfEdgeId)
    const retained = [...second.slice(outer), ...second.slice(0, outer)]
    const child = first.map(corner => {
      if (!cutIds.has(corner.halfEdgeId)) return corner
      const original = samples.get(corner.halfEdgeId)!
      const halfEdgeId = cornerIds.get(duplicateRole(original.a))!
      samples.set(halfEdgeId, { ...original, id: halfEdgeId })
      return { ...corner, halfEdgeId }
    })
    const childId = childIds.get(face.id)!
    parents.set(childId, face.id)
    return [{ ...face, corners: retained }, { id: childId, outerHalfEdgeId: child[0].halfEdgeId, corners: child }]
  })

  const segments: { role: string; vertices: MeshEdge['vertices'] }[] = edges.flatMap(edge => edge.vertices.map(vertex => ({
    role: JSON.stringify([edge.id, vertex]), vertices: [vertex, vertexIds.get(edge.id)!] as const,
  })))
  for (const { face, corners: [a, b] } of cuts) {
    segments.push({ role: ids.length === 2 ? 'connect' : JSON.stringify(['connect', face.id]),
      vertices: [vertexIds.get(edgeByHalf.get(a.halfEdgeId)!)!, vertexIds.get(edgeByHalf.get(b.halfEdgeId)!)!] })
  }
  const edgeIds = allocate('e', segments.map(segment => segment.role), source.edges.map(edge => edge.id))
  const rewrittenEdges = segments.map(segment => ({ id: edgeIds.get(segment.role)!, vertices: segment.vertices, halfEdgeIds: [] }))
  const mesh = { ...source, ...meshConnectivity([...source.vertices, ...vertices], faces, [...source.edges, ...rewrittenEdges]) }
  meshSnapshotToEditableSource(mesh)

  const uv = splitEdgeUvSource(input, mesh, Array.from(samples.values()), vertexIds, {
    stageId: operationId, namespace: 'poly-connect-edge-uv-v1', tool: 'Connect', faceParents: parents,
  })
  assertPrimitiveUvSource(uv, mesh)
  const inheritedSlots = Array.from(parents).flatMap(([child, face]) => {
    const slot = input.faceSlots[face]
    return slot === undefined ? [] : [[child, slot] as const]
  })
  const mask = input.mask ? new Set(input.mask) : null
  if (mask) for (const edge of edges) {
    if (edge.vertices.every(vertex => mask.has(vertex))) mask.add(vertexIds.get(edge.id)!)
  }
  const faceDomain = input.faceDomain
  const inheritedParents = Array.from(parents).flatMap(([child, face]) => {
    const parent = faceDomain?.parents.get(face)
    return parent === undefined ? [] : [[child, parent] as const]
  })
  const nextDomain = faceDomain && inheritedParents.length
    ? { ...faceDomain, parents: new Map([...Array.from(faceDomain.parents), ...inheritedParents]) } : faceDomain
  return { ...input, mesh, uv, faceSlots: inheritedSlots.length ? { ...input.faceSlots, ...Object.fromEntries(inheritedSlots) } : input.faceSlots,
    mask: mask ? Array.from(mask) : null, ...(nextDomain && { faceDomain: nextDomain }) }
}
