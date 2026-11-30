import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { meshFaceAreaVector } from '../../poly/meshTriangulation'

/** Area-weighted normals of the refined cage, independent of UV ownership.
 * Connected corner fans stop at residual sharp creases and open boundaries.
 * Each fan is visited once. Custom source normals are deliberately replaced;
 * these are approximate cage normals, not analytic limit derivatives. Source
 * positions/topology remain borrowed; returned faces/corners are detached. */
export function subdivisionNormals(mesh: MeshSnapshot, creases: ReadonlyMap<string, number>): MeshSnapshot {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const area = new Map(mesh.faces.map(face => [face.id, meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))]))
  const halves = new Map(mesh.halfEdges.map(half => [half.id, half])), normals = new Map<string, { x: number; y: number; z: number }>()
  for (const first of mesh.halfEdges) {
    if (normals.has(first.id)) continue
    const seen = new Set<string>(), pending = [first.id], sum = { x: 0, y: 0, z: 0 }
    while (pending.length) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      const half = halves.get(id)!, prev = halves.get(half.prevId)!, normal = area.get(half.faceId)!
      sum.x += normal.x; sum.y += normal.y; sum.z += normal.z
      if (half.twinId && !(creases.get(half.edgeId)! > 0)) pending.push(halves.get(half.twinId)!.nextId)
      if (prev.twinId && !(creases.get(prev.edgeId)! > 0)) pending.push(prev.twinId)
    }
    const length = Math.hypot(sum.x, sum.y, sum.z)
    if (!length) throw new Error('DEGENERATE: subdivision normal fan cancels.')
    const normal = { x: sum.x / length, y: sum.y / length, z: sum.z / length }
    for (const id of Array.from(seen)) normals.set(id, normal)
  }
  return { ...mesh, faces: mesh.faces.map(face => ({ ...face, corners: face.corners.map(corner => ({ ...corner, normal: normals.get(corner.halfEdgeId)! })) })) }
}
