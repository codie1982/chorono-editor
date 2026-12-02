import { Vector3 } from 'three'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'
import type { MeshSnapshot } from './meshSnapshot'

/** Shared planar, outward convex closed-polyhedron validation for Chamfer and
 * Bevel. Tolerance is in local metres and depends on the input's extent.
 * The point/normal maps are detached Three math values, owned by the caller. */
export function convexPolyhedronFrame(source: MeshSnapshot, label: string) {
  if (source.faces.length * source.vertices.length > 2_000_000) throw new Error(`${label} exceeds the convexity validation budget.`)
  if (source.edges.some(edge => edge.halfEdgeIds.length !== 2))
    throw new Error(`${label} requires a closed convex manifold. Close open boundaries first.`)
  triangulateMesh(source, { planarOnly: true })
  const positions = new Map(source.vertices.map(vertex => [vertex.id, new Vector3(vertex.position.x, vertex.position.y, vertex.position.z)]))
  const normals = new Map(source.faces.map(face => {
    const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))
    return [face.id, new Vector3(area.x, area.y, area.z).normalize()]
  }))
  const diameter = Math.max(...source.vertices.map(vertex => positions.get(vertex.id)!.distanceTo(positions.get(source.vertices[0].id)!)))
  const epsilon = Math.max(1e-9, diameter * 1e-8)
  const points = Array.from(positions.values())
  for (const face of source.faces) {
    const origin = positions.get(face.corners[0].vertexId)!, n = normals.get(face.id)!
    for (const point of points) {
      if (point.clone().sub(origin).dot(n) > epsilon) throw new Error(`${label} first profile requires an outward convex polyhedron.`)
    }
  }
  return { positions, normals, epsilon }
}
