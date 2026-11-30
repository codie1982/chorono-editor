import type { MeshFace, MeshSnapshot } from '../../poly/meshSnapshot'
import { meshConnectivity } from '../../poly/meshConnectivity'
import { generatedPolyIds } from '../generatedPolyIds'
import { catmullClarkPoints, decayCrease, type SubdivisionBoundary } from './catmullClark'

export interface SubdivisionStep {
  readonly mesh: MeshSnapshot
  readonly edgePoints: ReadonlyMap<string, string>
  readonly facePoints: ReadonlyMap<string, string>
  /** Child faces retain parent corner order; each child starts at its old vertex. */
  readonly childFaces: ReadonlyMap<string, readonly string[]>
  readonly childCorners: ReadonlyMap<string, readonly string[]>
  readonly edgeChildren: ReadonlyMap<string, readonly string[]>
  readonly creases: ReadonlyMap<string, number>
}

/** Refine one validated manifold cage into one quad per old corner. Old
 * vertices retain IDs; edge/face points, child faces/corners/edges derive from
 * stage, level and semantic IDs, never storage indices or coordinates.
 * Legacy corner UVs interpolate linearly, normals are replaced by the normal
 * adapter. Admission and final geometry/UV validation belong to the modifier.
 * Output maps carry provenance for attributes, masks and crease propagation. */
export function subdivideTopology(source: MeshSnapshot, stageId: string, level: number, boundary: SubdivisionBoundary, creases: ReadonlyMap<string, number>): SubdivisionStep {
  const allocate = (prefix: string, roles: readonly string[], reserved: readonly string[]) => generatedPolyIds('poly-subdivision-ids-v1', stageId, prefix, roles, reserved, String(level))
  const vertexIds = allocate('v', [...source.edges.map(edge => `edge:${edge.id}`), ...source.faces.map(face => `face:${face.id}`)], source.vertices.map(vertex => vertex.id))
  const edgePoints = new Map(source.edges.map(edge => [edge.id, vertexIds.get(`edge:${edge.id}`)!]))
  const facePoints = new Map(source.faces.map(face => [face.id, vertexIds.get(`face:${face.id}`)!]))
  const faceIds = allocate('f', source.halfEdges.map(half => half.id), source.faces.map(face => face.id))
  const cornerIds = allocate('h', source.halfEdges.flatMap(half => [0, 1, 2, 3].map(i => `${half.id}:${i}`)), source.halfEdges.map(half => half.id))
  const childCorners = new Map(source.halfEdges.map(half => [half.id, [0, 1, 2, 3].map(i => cornerIds.get(`${half.id}:${i}`)!)]))
  const halfById = new Map(source.halfEdges.map(half => [half.id, half]))
  const points = catmullClarkPoints(source, boundary, creases)
  const vertices = [...source.vertices.map(vertex => ({ id: vertex.id, position: points.vertices.get(vertex.id)! })),
    ...source.edges.map(edge => ({ id: edgePoints.get(edge.id)!, position: points.edges.get(edge.id)! })),
    ...source.faces.map(face => ({ id: facePoints.get(face.id)!, position: points.faces.get(face.id)! }))].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const childFaces = new Map<string, readonly string[]>(), faces: MeshFace[] = []
  for (const face of [...source.faces].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const children: string[] = [], count = face.corners.length
    const center = [0, 1].map(axis => face.corners.reduce((sum, corner) => sum + corner.uv[axis] / count, 0))
    face.corners.forEach((corner, i) => {
      const next = face.corners[(i + 1) % count], prev = face.corners[(i + count - 1) % count]
      const ids = [corner.vertexId, edgePoints.get(halfById.get(corner.halfEdgeId)!.edgeId)!, facePoints.get(face.id)!, edgePoints.get(halfById.get(prev.halfEdgeId)!.edgeId)!]
      const uv = [corner.uv, corner.uv.map((v, axis) => (v + next.uv[axis]) / 2), center, corner.uv.map((v, axis) => (v + prev.uv[axis]) / 2)]
      const corners = ids.map((vertexId, j) => ({ vertexId, halfEdgeId: childCorners.get(corner.halfEdgeId)![j], normal: corner.normal, uv: [uv[j][0], uv[j][1]] as const }))
      const id = faceIds.get(corner.halfEdgeId)!
      children.push(id); faces.push({ id, corners, outerHalfEdgeId: corners[0].halfEdgeId })
    })
    childFaces.set(face.id, children)
  }
  const key = (a: string, b: string) => JSON.stringify([a, b].sort())
  const pairs = new Map(faces.flatMap(face => face.corners.map((corner, i) => {
    const vertices = [corner.vertexId, face.corners[(i + 1) % 4].vertexId] as const
    return [key(...vertices), vertices] as const
  })))
  const edgeIds = allocate('e', Array.from(pairs.keys()), source.edges.map(edge => edge.id))
  const retained = Array.from(pairs).map(([pair, vertices]) => ({ id: edgeIds.get(pair)!, vertices, halfEdgeIds: [] }))
  const mesh = { ...source, ...meshConnectivity(vertices, faces, retained) }
  const edgeChildren = new Map(source.edges.map(edge => [edge.id, edge.vertices.map(id => edgeIds.get(key(id, edgePoints.get(edge.id)!))!)]))
  const nextCreases = new Map<string, number>()
  for (const [edge, value] of Array.from(creases)) if (decayCrease(value) > 0)
    for (const child of edgeChildren.get(edge)!) nextCreases.set(child, decayCrease(value))
  return { mesh, edgePoints, facePoints, childFaces, childCorners, edgeChildren, creases: nextCreases }
}
