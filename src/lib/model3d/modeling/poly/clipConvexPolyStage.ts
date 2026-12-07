import { Vector3 } from 'three'
import type { PolyStage } from '../stack/polyStackSource'
import type { MeshCorner, MeshFace } from './meshSnapshot'
import { meshConnectivity } from './meshConnectivity'
import { meshSnapshotToEditableSource } from './editableMeshSource'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import { splitEdgeUvSource, type EdgeSplitCorner } from './splitEdgeUvSource'

interface ClipPlane {
  readonly distance: (p: Vector3) => number
  readonly snap: (p: Vector3) => Vector3
  readonly epsilon: number
  readonly stageId: string
  readonly namespace: string
  readonly uvNamespace: string
  readonly label: string
}

/** Shared Sutherland–Hodgman clip of planar convex crossing faces. All points
 * are in object-local metres; positive signed distance is retained. Each
 * crossing edge produces one new vertex, with UV interpolation per face side.
 * Faces entirely on the plane are dropped to leave a boundary for cap/weld.
 * The plane adapter owns its tolerance, snap policy and stable ID namespace. */
export function clipConvexPolyStage(input: PolyStage, plane: ClipPlane): PolyStage {
  const source = input.mesh, positions = new Map(source.vertices.map(v => [v.id, new Vector3(v.position.x, v.position.y, v.position.z)]))
  const { epsilon, stageId, namespace, label } = plane
  const distances = new Map(source.vertices.map(({ id }) => {
    const d = plane.distance(positions.get(id)!)
    return [id, Math.abs(d) <= epsilon ? 0 : d] as const
  }))
  const distance = (id: string) => distances.get(id)!
  const crossing = source.edges.filter(edge => distance(edge.vertices[0]) * distance(edge.vertices[1]) < 0)
  const ids = generatedPolyIds(namespace, stageId, 'v', crossing.map(e => e.id), source.vertices.map(v => v.id))
  const cornerRoles = source.halfEdges.filter(h => ids.has(h.edgeId)).map(h => h.id)
  const corners = generatedPolyIds(namespace, stageId, 'h', cornerRoles, source.halfEdges.map(h => h.id))
  const halfById = new Map(source.halfEdges.map(h => [h.id, h]))
  const vertices = source.vertices.map(v => ({ ...v, position: distance(v.id) === 0 ? xyz(plane.snap(positions.get(v.id)!.clone())) : v.position }))
  const parents = new Map<string, readonly string[]>()
  for (const edge of crossing) {
    const [a, b] = edge.vertices.map(id => positions.get(id)!), t = distance(edge.vertices[0]) / (distance(edge.vertices[0]) - distance(edge.vertices[1]))
    const p = new Vector3(a.x, a.y, a.z).lerp(new Vector3(b.x, b.y, b.z), t)
    vertices.push({ id: ids.get(edge.id)!, position: xyz(plane.snap(p)) }); parents.set(ids.get(edge.id)!, edge.vertices)
  }
  const faces: MeshFace[] = [], samples: EdgeSplitCorner[] = []
  for (const face of source.faces) {
    const ds = face.corners.map(c => distance(c.vertexId))
    if (ds.every(d => d <= 0) && !ds.some(d => d > 0)) continue
    if (ds.every(d => d >= 0)) { faces.push(face); continue }
    const points = face.corners.map(c => positions.get(c.vertexId)!), area = meshFaceAreaVector(points), n = new Vector3(area.x, area.y, area.z).normalize()
    triangulateMesh({ ...source, faces: [face] }, { planarOnly: true })
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], c = points[(i + 2) % points.length]
      if (new Vector3(b.x-a.x, b.y-a.y, b.z-a.z).cross(new Vector3(c.x-b.x, c.y-b.y, c.z-b.z)).dot(n) < -(epsilon ** 2))
        throw new Error(`${label} requires convex crossing faces. Split concave faces first.`)
    }
    const loop: MeshCorner[] = []
    face.corners.forEach((a, i) => {
      const j = (i + 1) % face.corners.length, b = face.corners[j]
      if (ds[i] >= 0) loop.push(a)
      if (ds[i] * ds[j] >= 0) return
      const half = halfById.get(a.halfEdgeId)!, t = ds[i] / (ds[i] - ds[j]), id = corners.get(half.id)!
      const normal = new Vector3(a.normal.x, a.normal.y, a.normal.z).lerp(new Vector3(b.normal.x, b.normal.y, b.normal.z), t)
      if (normal.lengthSq() < 1e-20) normal.copy(n)
      normal.normalize()
      loop.push({ halfEdgeId: id, vertexId: ids.get(half.edgeId)!, uv: [a.uv[0]+(b.uv[0]-a.uv[0])*t, a.uv[1]+(b.uv[1]-a.uv[1])*t], normal: { x: normal.x, y: normal.y, z: normal.z } })
      samples.push({ id, a: a.halfEdgeId, b: b.halfEdgeId, t, edgeId: half.edgeId })
    })
    if (loop.length >= 3) faces.push({ ...face, outerHalfEdgeId: loop[0].halfEdgeId, corners: loop })
  }
  if (!faces.length) throw new Error(`${label} removes the whole surface. Change plane or kept side.`)
  const used = new Set(faces.flatMap(f => f.corners.map(c => c.vertexId))), pairs = new Map<string, readonly [string, string]>()
  const pair = (a: string, b: string) => JSON.stringify([a, b].sort())
  for (const face of faces) face.corners.forEach((c, i) => { const other = face.corners[(i+1)%face.corners.length].vertexId; pairs.set(pair(c.vertexId, other), [c.vertexId, other]) })
  const retained = new Map(source.edges.map(e => [pair(...e.vertices), e]))
  const edgeIds = generatedPolyIds(namespace, stageId, 'e', Array.from(pairs.keys()).filter(p => !retained.has(p)), source.edges.map(e => e.id))
  const edges = Array.from(pairs).map(([p, endpoints]) => retained.get(p) ?? { id: edgeIds.get(p)!, vertices: endpoints, halfEdgeIds: [] })
  const mesh = { ...source, ...meshConnectivity(vertices.filter(v => used.has(v.id)), faces, edges) }
  meshSnapshotToEditableSource(mesh)
  const uv = splitEdgeUvSource(input, mesh, samples, ids, { stageId, namespace: plane.uvNamespace, tool: label })
  const faceIds = new Set(faces.map(f => f.id)), selected = new Set(input.mask)
  return { mesh, uv, faceSlots: Object.fromEntries(Object.entries(input.faceSlots).filter(([id]) => faceIds.has(id))),
    mask: input.mask === null ? null : Array.from(used).filter(id => selected.has(id) || parents.get(id)?.every(p => selected.has(p))) }
}

/** Store only source coordinates, with no Three runtime state. */
function xyz(point: Vector3) { return { x: point.x, y: point.y, z: point.z } }
