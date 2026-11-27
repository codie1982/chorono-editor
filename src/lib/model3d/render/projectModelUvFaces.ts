import { Vector3, type Camera, type Mesh } from 'three'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { ModelUvScreenFace } from '../inspection/modelUvLayout'

/** Project stable UV corners through the prepared pose and camera. Native
 * polygons use their logical corners. Imported triangles use the current
 * draw stream, preserving source IDs through index expansion, skin and morph. */
export function projectModelUvFaces(mesh: Mesh, camera: Camera, ids: readonly string[], width: number, height: number,
  topology?: MeshSnapshot): readonly ModelUvScreenFace[] {
  const projected: { id: string; corners: { id: string; x: number; y: number; depth: number }[] }[] = [], p = new Vector3()
  const vertices = topology && new Map(topology.vertices.map(vertex => [vertex.id, vertex.position]))
  const index = mesh.geometry.index
  const triangles = Math.floor((index?.count ?? mesh.geometry.getAttribute('position').count) / 3)
  /** Convert a current mesh-local vertex into CSS coordinates. */
  const screen = (id: string) => {
    p.applyMatrix4(mesh.matrixWorld).project(camera)
    return { id, depth: p.z, x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2 }
  }
  for (const id of ids) {
    const ordinal = Number(id.slice(1))
    if (topology) {
      const face = topology.faces[ordinal]
      if (!face || !vertices) continue
      projected.push({ id, corners: face.corners.map(corner => {
        const { x, y, z } = vertices.get(corner.vertexId)!
        p.set(x, y, z)
        return screen(corner.halfEdgeId)
      }) })
    } else if (ordinal >= 0 && ordinal < triangles) {
      const corners = [0, 1, 2].map(j => {
        const corner = ordinal * 3 + j
        mesh.getVertexPosition(index?.getX(corner) ?? corner, p)
        return screen(`c${corner}`)
      })
      projected.push({ id, corners })
    }
  }
  return projected.filter(face => face.corners.every(point => Number.isFinite(point.x + point.y)
    && point.depth >= -1 && point.depth <= 1))
}
