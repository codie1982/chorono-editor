import type { MeshFace, MeshSnapshot } from './meshSnapshot'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { uvEdgeId } from '../../uv/uvTopology'
import { meshConnectivity } from './meshConnectivity'
import { editableMeshSnapshot } from './editableMeshSource'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { assertExtrudeCollisionFree, assertMeshSelfIntersectionFree } from './extrudeCollision'
import { planarFaceOffset } from './planarFaceOffset'

export interface PolySurface {
  readonly mesh: MeshSnapshot
  readonly uv: PrimitiveUvSource
  readonly faceSlots: Readonly<Record<string, string>>
}

/** Single planar convex face extrusion, with replacement cap and an open base
 * on an isolated Plane. Positions use signed object-local metres. Zero within
 * max(1e-9 m, face diameter * 1e-8) returns the original surface. Source is
 * immutable. New IDs advance the existing logical namespaces, never array
 * indices; replay is protected by the operation's topology fingerprint.
 * Cap corners retain IDs/UV values, side UVs use normalized perimeter and 0..1
 * height in every channel, with independent cap/side corner ownership.
 * Optional Face Bevel offset uses signed local metres (positive inward), moving
 * the cap footprint before height is applied and recomputing tapered side normals.
 * Optional positive cap scale is dimensionless about the mean of the cap vertices.
 * Rejects concavity, invalid/budgeted output and intersections before return. */
export function extrudeFace(input: PolySurface, faceId: string, distance: number, operationId: string, inset = 0, capScale = 1): PolySurface {
  if (!Number.isFinite(inset) || Math.abs(inset) > 1000) throw new Error('Face Bevel inset must be within ±1000 m.')
  if (!Number.isFinite(capScale) || capScale <= 0) throw new Error('Face Bevel cap scale must be finite and positive.')
  if (!Number.isFinite(distance) || Math.abs(distance) > 1000) throw new Error('Extrude distance must be finite and within ±1000 m.')
  const face = input.mesh.faces.find(value => value.id === faceId)
  if (!face) throw new Error(`Needs Rebind: Extrude face ${faceId} is missing.`)
  const positions = new Map(input.mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const points = face.corners.map(corner => positions.get(corner.vertexId)!)
  triangulateMesh({ ...input.mesh, faces: [face] }, { planarOnly: true })
  const n = meshFaceAreaVector(points), origin = points[0]
  const magnitude = Math.hypot(n.x, n.y, n.z)
  n.x /= magnitude; n.y /= magnitude; n.z /= magnitude
  const epsilon = Math.max(1e-9, ...points.map(p => Math.hypot(p.x - origin.x, p.y - origin.y, p.z - origin.z) * 1e-8))
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length], c = points[(i + 2) % points.length]
    const turn = ((b.y - a.y) * (c.z - b.z) - (b.z - a.z) * (c.y - b.y)) * n.x
      + ((b.z - a.z) * (c.x - b.x) - (b.x - a.x) * (c.z - b.z)) * n.y
      + ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) * n.z
    if (turn <= epsilon ** 2) throw new Error('Extrude requires one strictly convex planar face.')
  }
  if (Math.abs(distance) <= epsilon) return input
  const allocate = (prefix: string, ids: readonly string[]) => {
    let next = ids.reduce((max, id) => new RegExp(`^${prefix}\\d+$`).test(id) ? Math.max(max, Number(id.slice(1))) : max, -1) + 1
    return () => { if (next > 999999) throw new Error('Extrude logical ID budget exceeded.'); return `${prefix}${next++}` }
  }
  const vertexId = allocate('v', input.mesh.vertices.map(value => value.id))
  const faceName = allocate('f', input.mesh.faces.map(value => value.id))
  const cornerId = allocate('h', input.mesh.halfEdges.map(value => value.id))
  const edgeId = allocate('e', input.mesh.edges.map(value => value.id))
  const offset = Math.abs(inset) > epsilon ? planarFaceOffset(points, n, inset, epsilon, 'Face Bevel') : points
  const center = offset.reduce((sum, p) => ({ x: sum.x + p.x / offset.length, y: sum.y + p.y / offset.length, z: sum.z + p.z / offset.length }), { x: 0, y: 0, z: 0 })
  const footprint = capScale === 1 ? offset : offset.map(p => ({
    x: center.x + (p.x - center.x) * capScale, y: center.y + (p.y - center.y) * capScale, z: center.z + (p.z - center.z) * capScale,
  }))
  const added = footprint.map(p => ({ id: vertexId(), position: { x: p.x + distance * n.x, y: p.y + distance * n.y, z: p.z + distance * n.z } }))
  const cap: MeshFace = { ...face, corners: face.corners.map((corner, i) => ({ ...corner, vertexId: added[i].id })) }
  const lengths = points.map((p, i) => { const q = points[(i + 1) % points.length]; return Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) })
  const perimeter = lengths.reduce((sum, length) => sum + length, 0)
  const offsets = [0]
  for (const length of lengths) offsets.push(offsets.at(-1)! + length / perimeter)
  const sides = face.corners.map((corner, i): MeshFace => {
    const next = (i + 1) % points.length, a = points[i], b = points[next]
    const cross = { x: (b.y - a.y) * n.z - (b.z - a.z) * n.y,
      y: (b.z - a.z) * n.x - (b.x - a.x) * n.z, z: (b.x - a.x) * n.y - (b.y - a.y) * n.x }
    const length = Math.hypot(cross.x, cross.y, cross.z) * Math.sign(distance)
    const tapered = footprint === points ? undefined : meshFaceAreaVector([a, b, added[next].position, added[i].position])
    const size = tapered ? Math.hypot(tapered.x, tapered.y, tapered.z) : length
    const normal = tapered ? { x: tapered.x / size, y: tapered.y / size, z: tapered.z / size }
      : { x: cross.x / length, y: cross.y / length, z: cross.z / length }
    const uv = [[offsets[i], 0], [offsets[i + 1], 0], [offsets[i + 1], 1], [offsets[i], 1]] as const
    const ids = [corner.vertexId, face.corners[next].vertexId, added[next].id, added[i].id]
    const corners = ids.map((vertexId, j) => ({ vertexId, halfEdgeId: cornerId(), normal, uv: [uv[j][0], 1 - uv[j][1]] as const }))
    return { id: faceName(), outerHalfEdgeId: corners[0].halfEdgeId, corners }
  })
  const faces = [...input.mesh.faces.map(value => value.id === faceId ? cap : value), ...sides]
  const mesh = { ...input.mesh, ...meshConnectivity([...input.mesh.vertices, ...added], faces, input.mesh.edges, edgeId) }
  editableMeshSnapshot({ version: 1, topologyRevision: 0, positionRevision: 0, attributeRevision: 0,
    vertices: mesh.vertices.map(({ id, position }) => ({ id, position })), faces,
    edges: mesh.edges.map(({ id, vertices }) => ({ id, vertices })) })
  if (footprint === points) assertExtrudeCollisionFree(mesh, new Set([faceId, ...sides.map(side => side.id)]), epsilon, operationId)
  else assertMeshSelfIntersectionFree(mesh, epsilon, 'Face Bevel')
  const uv: PrimitiveUvSource = { ...input.uv, channels: input.uv.channels.map(channel => {
    const corners = { ...channel.corners }, values = { ...channel.points }
    const pointId = allocate('p', Object.keys(values))
    for (const corner of cap.corners) { const id = pointId(); values[id] = channel.points[channel.corners[corner.halfEdgeId]]; corners[corner.halfEdgeId] = id }
    for (const side of sides) for (const corner of side.corners) {
      const id = pointId(); values[id] = [corner.uv[0], 1 - corner.uv[1]]; corners[corner.halfEdgeId] = id
    }
    const used = new Set(Object.values(corners))
    for (const id of Object.keys(values)) if (!used.has(id)) delete values[id]
    const seam = [...cap.corners.map((corner, i) => uvEdgeId(corner.vertexId, cap.corners[(i + 1) % cap.corners.length].vertexId)),
      uvEdgeId(face.corners[0].vertexId, cap.corners[0].vertexId)]
    return { ...channel, corners, points: values, seams: Array.from(new Set([...(channel.seams ?? []), ...seam])) }
  }) }
  assertPrimitiveUvSource(uv, mesh)
  const faceSlots = { ...input.faceSlots }
  for (const side of sides) if (input.faceSlots[faceId]) faceSlots[side.id] = input.faceSlots[faceId]
  return { mesh, uv, faceSlots }
}
