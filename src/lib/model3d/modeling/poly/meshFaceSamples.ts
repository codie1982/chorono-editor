import { Triangle, Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { MeshSnapshot } from './meshSnapshot'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'

export interface MeshFaceSample { readonly id: string; readonly faceId: string; readonly position: ModelVector }
export interface MeshFaceStencil { readonly corners: readonly string[]; readonly weights: readonly number[] }

/** Piecewise-linear face-corner interpolation stencils for planar local-metre
 * faces. Uses the authoritative triangulator and installed barycentric math;
 * never blends across a UV seam or separate face. Points on a triangle edge
 * use its first deterministic triangle. Rejects off-plane/outside samples and
 * work above 2M triangle queries. Inputs borrowed, output detached CPU records.
 * Bevel/Inset use these weights independently in every admitted UV channel. */
export function meshFaceSamples(mesh: MeshSnapshot, queries: readonly MeshFaceSample[], label: string): ReadonlyMap<string, MeshFaceStencil> {
  const requested = new Set(queries.map(query => query.faceId)), faces = mesh.faces.filter(face => requested.has(face.id))
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, new Vector3(vertex.position.x, vertex.position.y, vertex.position.z)]))
  const count = new Map<string, number>()
  for (const query of queries) count.set(query.faceId, (count.get(query.faceId) ?? 0) + 1)
  if (faces.length !== requested.size || faces.reduce((sum, face) => sum + count.get(face.id)! * (face.corners.length - 2), 0) > 2_000_000) throw new Error(`${label} face sampling target or budget is invalid.`)
  const triangles = triangulateMesh({ ...mesh, faces }, { planarOnly: true })
  const info = new Map(faces.map(face => {
    const points = face.corners.map(corner => positions.get(corner.vertexId)!), origin = points[0], area = meshFaceAreaVector(points), normal = new Vector3(area.x, area.y, area.z).normalize()
    return [face.id, { origin, normal, epsilon: Math.max(1e-9, ...points.map(p => p.distanceTo(origin) * 1e-8)), triangles: triangles.filter(t => t.faceId === face.id) }]
  }))
  const result = new Map<string, MeshFaceStencil>()
  for (const query of queries) {
    const face = info.get(query.faceId)!, p = new Vector3(query.position.x, query.position.y, query.position.z)
    if (Math.abs(p.clone().sub(face.origin).dot(face.normal)) > face.epsilon) throw new Error(`${label} sample leaves its face plane.`)
    for (const triangle of face.triangles) {
      const [a, b, c] = triangle.corners.map(corner => positions.get(corner.vertexId)!), w = Triangle.getBarycoord(p, a, b, c, new Vector3())
      if (w && Math.min(w.x, w.y, w.z) >= -1e-8) { result.set(query.id, { corners: triangle.corners.map(corner => corner.halfEdgeId), weights: [w.x, w.y, w.z] }); break }
    }
    if (!result.has(query.id)) throw new Error(`${label} offset leaves a source face boundary. Reduce the distance.`)
  }
  return result
}
