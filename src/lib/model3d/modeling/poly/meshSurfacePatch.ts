import { Vector3 } from 'three'
import type { PolyStage } from '../stack/polyStackSource'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { uvEdgeId } from '../../uv/uvTopology'
import type { UvPoint } from '../../uv/modelUvChannels'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import type { MeshEdge, MeshFace, MeshVertex } from './meshSnapshot'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { meshConnectivity } from './meshConnectivity'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { assertMeshSelfIntersectionFree } from './extrudeCollision'

export interface SurfacePatchFace {
  readonly role: string
  readonly vertices: readonly string[]
  readonly parent?: string
  readonly uv?: readonly UvPoint[]
}

/** Allocate stable logical IDs in each mesh domain for one topology operation. */
export function polyToolIds(operation: string, scope: string, input: PolyStage) {
  const reserved = { v: input.mesh.vertices, f: input.mesh.faces, h: input.mesh.halfEdges, e: input.mesh.edges }
  return (prefix: keyof typeof reserved, roles: readonly string[]) =>
    generatedPolyIds(scope, operation, prefix, roles, reserved[prefix].map(item => item.id))
}

/** Append oriented faces to an already validated local-metre manifold, leaving
 * surviving face/corner fields intact. New faces get flat normals and explicit
 * strip or projected UVs independently in every channel. New slot bindings
 * inherit the named parent. Added IDs are deterministic and collisions, invalid
 * contours or exceeded mesh budgets reject before an output stage is returned. */
export function appendSurfacePatch(input: PolyStage, vertices: readonly MeshVertex[], patches: readonly SurfacePatchFace[],
  operation: string, label: string, options: { planar?: boolean; mask?: readonly string[] | null } = {}): PolyStage {
  const all = [...input.mesh.vertices, ...vertices]
  const positions = new Map(all.map(vertex => [vertex.id, vertex.position]))
  const scope = `poly-${label.toLowerCase().replaceAll(' ', '-')}-v1`, ids = polyToolIds(operation, scope, input)
  const faceIds = ids('f', patches.map(patch => patch.role))
  const roles = patches.flatMap(patch => patch.vertices.map((_, i) => `${patch.role}:${i}`))
  const cornerIds = ids('h', roles)
  const faces: MeshFace[] = patches.map(patch => {
    const points = patch.vertices.map(id => positions.get(id)!)
    const a = meshFaceAreaVector(points), length = Math.hypot(a.x, a.y, a.z)
    if (!Number.isFinite(length) || length <= 1e-18) throw new Error(`${label} would create a degenerate face.`)
    const normal = { x: a.x / length, y: a.y / length, z: a.z / length }
    const uv = patch.uv ?? planarPatchUv(points, new Vector3(normal.x, normal.y, normal.z))
    const corners = patch.vertices.map((vertexId, i) => ({
      vertexId, halfEdgeId: cornerIds.get(`${patch.role}:${i}`)!, normal, uv: uv[i],
    }))
    return { id: faceIds.get(patch.role)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
  })
  const present = new Set(input.mesh.edges.map(edge => uvEdgeId(...edge.vertices)))
  const edgePairs = new Map<string, MeshEdge['vertices']>()
  for (const face of faces) face.corners.forEach((corner, i) => {
    const pair = [corner.vertexId, face.corners[(i + 1) % face.corners.length].vertexId] as const
    const key = uvEdgeId(...pair)
    if (!present.has(key)) edgePairs.set(key, pair)
  })
  const edgeIds = ids('e', Array.from(edgePairs.keys()))
  const addedEdges = Array.from(edgePairs, ([key, vertices]) => ({ id: edgeIds.get(key)!, vertices, halfEdgeIds: [] }))
  const mesh = { ...input.mesh, ...meshConnectivity(all, [...input.mesh.faces, ...faces], [...input.mesh.edges, ...addedEdges]) }
  meshSnapshotToEditableSource(mesh)
  if (options.planar) triangulateMesh({ ...mesh, faces }, { planarOnly: true })
  const origin = all[0].position
  const span = all.reduce((max, { position: p }) => Math.max(max, Math.hypot(p.x - origin.x, p.y - origin.y, p.z - origin.z)), 0)
  assertMeshSelfIntersectionFree(mesh, Math.max(1e-9, span * 1e-8), label)

  const uv = { ...input.uv, channels: input.uv.channels.map(channel => {
    const points = { ...channel.points }, corners = { ...channel.corners }
    const added = faces.flatMap(face => face.corners)
    const pointIds = generatedPolyIds(scope, operation, 'p', added.map(c => c.halfEdgeId), Object.keys(points), channel.id)
    for (const corner of added) {
      const id = pointIds.get(corner.halfEdgeId)!
      corners[corner.halfEdgeId] = id
      points[id] = corner.uv
    }
    return { ...channel, points, corners }
  }) }
  assertPrimitiveUvSource(uv, mesh)
  const faceSlots = { ...input.faceSlots }
  const parents = input.faceDomain && new Map(input.faceDomain.parents)
  patches.forEach((patch, i) => {
    if (!patch.parent) return
    const slot = input.faceSlots[patch.parent]
    if (slot !== undefined) faceSlots[faces[i].id] = slot
    const parent = input.faceDomain?.parents.get(patch.parent)
    if (parent !== undefined) parents?.set(faces[i].id, parent)
  })
  return { ...input, mesh, uv, faceSlots, mask: options.mask === undefined ? input.mask : options.mask,
    ...(input.faceDomain && parents && { faceDomain: { ...input.faceDomain, parents } }) }
}

/** Normalize an oriented face-plane projection into its own UV chart. */
function planarPatchUv(points: readonly { x: number; y: number; z: number }[], normal: Vector3): UvPoint[] {
  const origin = new Vector3(points[0].x, points[0].y, points[0].z)
  const point = (p: typeof points[number]) => new Vector3(p.x, p.y, p.z).sub(origin)
  const u = point(points[1]).normalize(), v = normal.clone().cross(u)
  const projected = points.map(p => { const q = point(p); return [q.dot(u), q.dot(v)] as const })
  const limits = ([0, 1] as const).map(i => [Math.min(...projected.map(p => p[i])), Math.max(...projected.map(p => p[i]))])
  return projected.map(([x, y]) => [
    (x - limits[0][0]) / (limits[0][1] - limits[0][0] || 1),
    (y - limits[1][0]) / (limits[1][1] - limits[1][0] || 1),
  ])
}
