import { Vector3 } from 'three'
import type { PolyStage } from '../polyStackSource'
import type { MeshCorner, MeshFace } from '../../poly/meshSnapshot'
import { meshConnectivity } from '../../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../../poly/editableMeshSource'
import { meshFaceAreaVector, triangulateMesh } from '../../poly/meshTriangulation'
import { generatedPolyIds } from '../generatedPolyIds'
import { bisectedUvSource, type BisectCorner } from './bisectedUvSource'
import type { MirrorAxis } from './mirrorSettings'

/** Sutherland–Hodgman cut of planar convex crossing polygons. Plane points
 * snap within scale-relative epsilon; coplanar faces are removed to open the
 * seam before reflection. One intersection per original edge; corner UVs stay
 * face-varying. Concave crossing polygons require a future multi-loop splitter
 * and reject explicitly. IDs depend on source roles, never coordinates. */
export function bisectPolyStage(input: PolyStage, stageId: string, axis: MirrorAxis, offset: number, negative: boolean): PolyStage {
  const source = input.mesh, positions = new Map(source.vertices.map(v => [v.id, v.position]))
  const span = Math.max(...source.vertices.map(v => v.position[axis])) - Math.min(...source.vertices.map(v => v.position[axis]))
  const epsilon = Math.max(1e-9, span * 1e-8), sign = negative ? -1 : 1
  const distance = (id: string) => { const d = (positions.get(id)![axis] - offset) * sign; return Math.abs(d) <= epsilon ? 0 : d }
  const crossing = source.edges.filter(edge => distance(edge.vertices[0]) * distance(edge.vertices[1]) < 0)
  const ids = generatedPolyIds('poly-mirror-bisect-v1', stageId, 'v', crossing.map(e => e.id), source.vertices.map(v => v.id))
  const cornerRoles = source.halfEdges.filter(h => ids.has(h.edgeId)).map(h => h.id)
  const corners = generatedPolyIds('poly-mirror-bisect-v1', stageId, 'h', cornerRoles, source.halfEdges.map(h => h.id))
  const halfById = new Map(source.halfEdges.map(h => [h.id, h]))
  const vertices = source.vertices.map(v => ({ ...v, position: distance(v.id) === 0 ? { ...v.position, [axis]: offset } : v.position }))
  const parents = new Map<string, readonly string[]>()
  for (const edge of crossing) {
    const [a, b] = edge.vertices.map(id => positions.get(id)!), t = distance(edge.vertices[0]) / (distance(edge.vertices[0]) - distance(edge.vertices[1]))
    const p = new Vector3(a.x, a.y, a.z).lerp(new Vector3(b.x, b.y, b.z), t)
    vertices.push({ id: ids.get(edge.id)!, position: { x: p.x, y: p.y, z: p.z, [axis]: offset } }); parents.set(ids.get(edge.id)!, edge.vertices)
  }
  const faces: MeshFace[] = [], samples: BisectCorner[] = []
  for (const face of source.faces) {
    const ds = face.corners.map(c => distance(c.vertexId))
    if (ds.every(d => d <= 0) && !ds.some(d => d > 0)) continue
    if (ds.every(d => d >= 0)) { faces.push(face); continue }
    const points = face.corners.map(c => positions.get(c.vertexId)!), area = meshFaceAreaVector(points), n = new Vector3(area.x, area.y, area.z).normalize()
    triangulateMesh({ ...source, faces: [face] }, { planarOnly: true })
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], c = points[(i + 2) % points.length]
      if (new Vector3(b.x-a.x, b.y-a.y, b.z-a.z).cross(new Vector3(c.x-b.x, c.y-b.y, c.z-b.z)).dot(n) < -(epsilon ** 2))
        throw new Error('Mirror bisect requires convex crossing faces. Split concave faces first.')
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
  if (!faces.length) throw new Error('Mirror bisect removes the whole surface. Change plane or kept side.')
  const used = new Set(faces.flatMap(f => f.corners.map(c => c.vertexId))), pairs = new Map<string, readonly [string, string]>()
  const pair = (a: string, b: string) => JSON.stringify([a, b].sort())
  for (const face of faces) face.corners.forEach((c, i) => { const other = face.corners[(i+1)%face.corners.length].vertexId; pairs.set(pair(c.vertexId, other), [c.vertexId, other]) })
  const retained = new Map(source.edges.map(e => [pair(...e.vertices), e]))
  const edgeIds = generatedPolyIds('poly-mirror-bisect-v1', stageId, 'e', Array.from(pairs.keys()).filter(p => !retained.has(p)), source.edges.map(e => e.id))
  const edges = Array.from(pairs).map(([p, endpoints]) => retained.get(p) ?? { id: edgeIds.get(p)!, vertices: endpoints, halfEdgeIds: [] })
  const mesh = { ...source, ...meshConnectivity(vertices.filter(v => used.has(v.id)), faces, edges) }
  meshSnapshotToEditableSource(mesh)
  const uv = bisectedUvSource(input, mesh, samples, ids, stageId)
  const faceIds = new Set(faces.map(f => f.id)), selected = new Set(input.mask)
  return { mesh, uv, faceSlots: Object.fromEntries(Object.entries(input.faceSlots).filter(([id]) => faceIds.has(id))),
    mask: input.mask === null ? null : Array.from(used).filter(id => selected.has(id) || parents.get(id)?.every(p => selected.has(p))) }
}
