import type { MeshSnapshot } from './meshSnapshot'
import { triangulateMesh, type MeshRenderTriangle } from './meshTriangulation'
/** Oriented local-metre³ volume of a face subset. Meaningful as enclosed
 * volume only for closed orientable components; caller admits topology. A
 * translated origin reduces large-coordinate cancellation. Triangles may be
 * borrowed from a same-mesh precomputation; input/source buffers are untouched. */
export function meshSignedVolume(mesh: MeshSnapshot, faces: ReadonlySet<string>, triangles: readonly MeshRenderTriangle[] = triangulateMesh(mesh)): number {
  const origin = mesh.vertices[0].position, positions = new Map(mesh.vertices.map(v => [v.id, v.position])); let volume = 0
  for (const triangle of triangles) if (faces.has(triangle.faceId)) {
    const [a, b, c] = triangle.corners.map(corner => { const p = positions.get(corner.vertexId)!; return { x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z } })
    volume += (a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)) / 6
  }
  return volume
}
