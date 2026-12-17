import type { MeshTopologyEdit } from '@/lib/geometry/mesh2d/edit/topologyEdit'
import type { MeshComponentSelection } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'

/** Resolve one viewport click into a replayable local insertion. Use the
 * displayed segment, so a nonuniform parent or zoom cannot move the picked
 * point along its edge. Logical facets hide renderer-only diagonals. */
export function addVertexPick(model: MeshComponentSelection, matrix: Matrix2D, point: { x:number; y:number },
  zoom: number, topologyHash: string, vertexId: string): MeshTopologyEdit {
  if (model.pick('point', point, 4 / zoom)) throw new Error('A vertex is already here. Choose another position.')
  const edgeId = model.pick('edge', point, 5 / zoom)
  if (edgeId) {
    const edge = model.edges.find(candidate => candidate.id === edgeId)!
    const a = model.points[edge.a], b = model.points[edge.b]
    const { t } = distToSegmentSq(point.x, point.y, a.x, a.y, b.x, b.y)
    return { kind:'splitEdge', ids:[edgeId], topologyHash, vertexId, t }
  }
  const faceId = model.pick('face', point, 0)
  if (!faceId) throw new Error('Pick an edge or a face. Mesh vertices must belong to a face.')
  if (Math.abs(matrix.determinant()) < 1e-9) throw new Error('Cannot place a vertex on a collapsed transform.')
  const { x,y } = matrix.invert().applyToPoint(point)
  return { kind:'addVertex', ids:[faceId], topologyHash, vertexId, x,y }
}
