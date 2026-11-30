import type { MeshFace, MeshHalfEdge, MeshSnapshot } from '../../poly/meshSnapshot'
import type { PrimitiveUvSource } from '../../../uv/primitiveUvChannels'
import { uvEdgeId } from '../../../uv/uvTopology'
import { generatedPolyIds } from '../generatedPolyIds'

/** Independent rim charts in each channel: U is normalized oriented boundary
 * arclength, V=1 outer and 0 inner. Original/inner charts and metadata remain
 * intact. Rim points have independent ownership; both surface joins and one
 * vertical edge per loop are explicit seams. No new geometry or source edits. */
export function shellRimUv(source: PrimitiveUvSource, mesh: MeshSnapshot, loops: readonly (readonly MeshHalfEdge[])[], rims: ReadonlyMap<string, MeshFace>, innerVertices: ReadonlyMap<string, string>, stageId: string): PrimitiveUvSource {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const coordinates = new Map<string, readonly [number, number]>(), seams: string[] = []
  for (const loop of loops) {
    const lengths = loop.map(half => { const a = positions.get(half.from)!, b = positions.get(half.to)!; return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) })
    const perimeter = lengths.reduce((sum, value) => sum + value, 0); let u = 0
    loop.forEach((half, i) => {
      const next = u + lengths[i] / perimeter, face = rims.get(half.id)!
      const values = [[next, 1], [u, 1], [u, 0], [next, 0]] as const
      face.corners.forEach((corner, j) => coordinates.set(corner.halfEdgeId, values[j]))
      seams.push(uvEdgeId(half.from, half.to), uvEdgeId(innerVertices.get(half.from)!, innerVertices.get(half.to)!)); u = next
    })
    seams.push(uvEdgeId(loop[0].from, innerVertices.get(loop[0].from)!))
  }
  return { ...source, channels: source.channels.map(channel => {
    const ids = generatedPolyIds('poly-shell-rim-uv-v1', stageId, 'p', Array.from(coordinates.keys()), Object.keys(channel.points), channel.id)
    const points = { ...channel.points }, corners = { ...channel.corners }
    for (const [corner, value] of Array.from(coordinates)) { const id = ids.get(corner)!; corners[corner] = id; points[id] = value }
    return { ...channel, points, corners, seams: Array.from(new Set([...(channel.seams ?? []), ...seams])) }
  }) }
}
