import { Triangle, Vector3 } from 'three'
import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { triangulateMesh } from '../../poly/meshTriangulation'
import type { PrimitiveUvSource } from '../../../uv/primitiveUvChannels'
import { uvEdgeId } from '../../../uv/uvTopology'
import { generatedPolyIds } from '../generatedPolyIds'

/** Sample each retained face's original piecewise-linear UV field at its new
 * contact vertices. Geometry remains welded; charts own independent points so
 * no old UV seam can accidentally merge. New strips use normalized edge and
 * circular-profile arclength; junctions use independent disk charts. Original
 * face IDs, corner pins, winding, pack rules/groups and channel headers survive.
 * All generated edges are explicit UV seams; old edge cuts no longer identify
 * edges and are replaced by these cuts. Existing packing groups may require
 * the UV editor's normal rebind after island boundaries change. Pure CPU. */
export function bevelUvSource(source: PrimitiveUvSource, before: MeshSnapshot, after: MeshSnapshot, stageId: string): PrimitiveUvSource {
  const point = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z)
  const oldPositions = new Map(before.vertices.map(vertex => [vertex.id, point(vertex.position)]))
  const newPositions = new Map(after.vertices.map(vertex => [vertex.id, point(vertex.position)]))
  const triangles = triangulateMesh(before, { planarOnly: true }), retained = new Set(before.faces.map(face => face.id))
  const weights = new Map<string, { corners: readonly string[]; weights: readonly number[] }>()
  for (const face of after.faces) if (retained.has(face.id)) for (const corner of face.corners) {
    let found = false
    for (const triangle of triangles.filter(value => value.faceId === face.id)) {
      const [a, b, c] = triangle.corners.map(value => oldPositions.get(value.vertexId)!)
      const bary = Triangle.getBarycoord(newPositions.get(corner.vertexId)!, a, b, c, new Vector3())
      if (bary && Math.min(bary.x, bary.y, bary.z) >= -1e-8) {
        weights.set(corner.halfEdgeId, { corners: triangle.corners.map(value => value.halfEdgeId), weights: [bary.x, bary.y, bary.z] }); found = true; break
      }
    }
    if (!found) throw new Error('Bevel width leaves a face boundary. Reduce Width.')
  }
  const seams = after.edges.map(edge => uvEdgeId(...edge.vertices))
  return { ...source, channels: source.channels.map(channel => {
    const ids = generatedPolyIds('poly-bevel-uv-v1', stageId, 'p', after.halfEdges.map(half => half.id), [], channel.id)
    const points: Record<string, readonly [number, number]> = {}, corners: Record<string, string> = {}
    for (const face of after.faces) for (const corner of face.corners) {
      const blend = weights.get(corner.halfEdgeId)
      const uv: readonly [number, number] = blend ? [0, 1].map(axis => blend.weights.reduce((sum, w, i) => sum + w * channel.points[channel.corners[blend.corners[i]]][axis], 0)) as [number, number] : corner.uv
      const id = ids.get(corner.halfEdgeId)!; corners[corner.halfEdgeId] = id; points[id] = uv
    }
    return { ...channel, corners, points, seams, ...(channel.cuts && { cuts: seams }) }
  }) }
}
