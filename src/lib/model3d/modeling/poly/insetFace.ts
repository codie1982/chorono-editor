import { Vector3 } from 'three'
import type { MeshFace } from './meshSnapshot'
import type { PolyStage } from '../stack/polyStackSource'
import { meshConnectivity } from './meshConnectivity'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { assertMeshSelfIntersectionFree } from './extrudeCollision'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { planarOffsetJoin } from '../../../geometry/planar/offsetJoin'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { meshFaceSamples } from './meshFaceSamples'

/** P02 single planar-face even Inset. Projects to an explicit orthonormal 2D
 * basis and reuses 2D spline offset-line intersections (negative right-offset
 * means inward in this CCW face basis). Strict miter ratio8, no hidden bevel
 * fallback. Concave simple faces work until the first collapse/split event;
 * reversed edges, outside points, non-simple frames and intersections reject.
 * Distance in local metres, zero within face-relative tolerance is identity.
 * Cap keeps source face/corner IDs. Frame gets stable operation/source IDs,
 * parent slots and flat normals. UV fields sample the same planar source in
 * each channel, retaining outer ownership/seams and independently binding new
 * vertices. Pins/winding/pack metadata on the retained cap survive. Pure CPU. */
export function insetFace(input: PolyStage, faceId: string, distance: number, operationId: string): PolyStage {
  if (!Number.isFinite(distance) || distance < 0 || distance > 1000) throw new Error('Inset distance must be 0–1000 local metres.')
  const source = input.mesh, face = source.faces.find(face => face.id === faceId)
  if (!face) throw new Error('Needs Rebind: Inset face is missing.')
  triangulateMesh({ ...source, faces: [face] }, { planarOnly: true })
  const positions = new Map(source.vertices.map(vertex => [vertex.id, new Vector3(vertex.position.x, vertex.position.y, vertex.position.z)]))
  const points = face.corners.map(corner => positions.get(corner.vertexId)!), origin = points[0], area = meshFaceAreaVector(points), n = new Vector3(area.x, area.y, area.z).normalize()
  const u = points[1].clone().sub(origin).normalize(), v = n.clone().cross(u), epsilon = Math.max(1e-9, ...points.map(p => p.distanceTo(origin) * 1e-8))
  if (distance <= epsilon) return input
  const count = points.length, triangles = source.faces.reduce((sum, face) => sum + face.corners.length - 2, 0) + count * 2
  if (source.vertices.length + count > 8192 || source.faces.length + count > 8192 || source.halfEdges.length + 4 * count > 32768
    || source.faces.reduce((sum, face) => sum + face.corners.length ** 2, 0) + count * 16 > 2_000_000 || triangles * (triangles - 1) / 2 > 2_000_000) throw new Error('Inset exceeds the editable mesh or collision budget.')
  const ring = points.map(p => { const d = p.clone().sub(origin); return { x: d.dot(u), y: d.dot(v) } })
  const inner = ring.map((p, i) => {
    const prev = ring[(i + count - 1) % count], next = ring[(i + 1) % count]
    const a = Math.hypot(p.x - prev.x, p.y - prev.y), b = Math.hypot(next.x - p.x, next.y - p.y)
    const joined = planarOffsetJoin(p, { x: (p.x - prev.x) / a, y: (p.y - prev.y) / a }, { x: (next.x - p.x) / b, y: (next.y - p.y) / b }, -distance,
      { join: 'miter', miterLimit: 8, tolerance: epsilon })
    if (joined.points.length !== 1 || Math.hypot(joined.points[0].x - p.x, joined.points[0].y - p.y) > distance * 8) throw new Error('Inset miter limit exceeded. Reduce distance or simplify the corner.')
    return joined.points[0]
  })
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count, dx = ring[j].x - ring[i].x, dy = ring[j].y - ring[i].y
    if ((inner[j].x - inner[i].x) * dx + (inner[j].y - inner[i].y) * dy <= epsilon * Math.hypot(dx, dy)) throw new Error('Inset collapses an edge or crosses the first contour split. Reduce distance.')
  }
  const allocate = (prefix: string, roles: readonly string[], reserved: readonly string[]) => generatedPolyIds('poly-inset-ids-v1', operationId, prefix, roles, reserved)
  const vertexIds = allocate('v', face.corners.map(c => c.halfEdgeId), source.vertices.map(v => v.id)), faceIds = allocate('f', face.corners.map(c => c.halfEdgeId), source.faces.map(f => f.id))
  const cornerIds = allocate('h', face.corners.flatMap(c => [0, 1, 2, 3].map(i => `${c.halfEdgeId}:${i}`)), source.halfEdges.map(h => h.id))
  const edgeIds = allocate('e', face.corners.flatMap(c => [`inner:${c.halfEdgeId}`, `spoke:${c.halfEdgeId}`]), source.edges.map(e => e.id))
  const added = inner.map((p, i) => { const q = origin.clone().addScaledVector(u, p.x).addScaledVector(v, p.y); return { id: vertexIds.get(face.corners[i].halfEdgeId)!, position: { x: q.x, y: q.y, z: q.z } } })
  const cap = { ...face, corners: face.corners.map((corner, i) => ({ ...corner, vertexId: added[i].id })) }
  const stencils = meshFaceSamples(source, cap.corners.map((corner, i) => ({ id: corner.halfEdgeId, faceId, position: added[i].position })), 'Inset')
  const normal = { x: n.x, y: n.y, z: n.z }
  const frames: MeshFace[] = face.corners.map((corner, i) => {
    const next = (i + 1) % count, members = [corner.vertexId, face.corners[next].vertexId, added[next].id, added[i].id]
    const corners = members.map((vertexId, j) => ({ vertexId, halfEdgeId: cornerIds.get(`${corner.halfEdgeId}:${j}`)!, uv: corner.uv, normal }))
    return { id: faceIds.get(corner.halfEdgeId)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
  })
  const retained = [...source.edges, ...face.corners.flatMap((corner, i) => [
    { id: edgeIds.get(`inner:${corner.halfEdgeId}`)!, vertices: [added[i].id, added[(i + 1) % count].id] as [string, string], halfEdgeIds: [] },
    { id: edgeIds.get(`spoke:${corner.halfEdgeId}`)!, vertices: [corner.vertexId, added[i].id] as [string, string], halfEdgeIds: [] },
  ])]
  const mesh = { ...source, ...meshConnectivity([...source.vertices, ...added], [...source.faces.map(value => value === face ? cap : value), ...frames], retained) }
  meshSnapshotToEditableSource(mesh); assertMeshSelfIntersectionFree(mesh, epsilon, 'Inset')
  const uv = { ...input.uv, channels: input.uv.channels.map(channel => {
    const ids = allocate('p', face.corners.map(corner => `${channel.id}:${corner.halfEdgeId}`), Object.keys(channel.points)), points = { ...channel.points }, corners = { ...channel.corners }
    face.corners.forEach(corner => {
      const blend = stencils.get(corner.halfEdgeId)!, id = ids.get(`${channel.id}:${corner.halfEdgeId}`)!
      points[id] = [0, 1].map(axis => blend.weights.reduce((sum, weight, i) => sum + weight * channel.points[channel.corners[blend.corners[i]]][axis], 0)) as [number, number]
      corners[corner.halfEdgeId] = id
    })
    frames.forEach((frame, i) => {
      const j = (i + 1) % count, sourceCorners = [face.corners[i], face.corners[j], face.corners[j], face.corners[i]]
      frame.corners.forEach((corner, index) => { corners[corner.halfEdgeId] = (index < 2 ? channel.corners : corners)[sourceCorners[index].halfEdgeId] })
    })
    const winding = channel.winding && { ...channel.winding }
    if (winding && channel.winding![faceId]) for (const frame of frames) winding[frame.id] = channel.winding![faceId]
    return { ...channel, points, corners, ...(winding && { winding }) }
  }) }
  assertPrimitiveUvSource(uv, mesh)
  const faceSlots = { ...input.faceSlots }, mask = input.mask && [...input.mask], selected = new Set(input.mask)
  frames.forEach(frame => { if (input.faceSlots[faceId]) faceSlots[frame.id] = input.faceSlots[faceId] })
  if (mask) face.corners.forEach((corner, i) => { if (selected.has(corner.vertexId)) mask.push(added[i].id) })
  return { mesh, uv, faceSlots, mask }
}
