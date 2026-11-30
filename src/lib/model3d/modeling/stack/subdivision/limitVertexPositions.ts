import type { MeshEdge, MeshSnapshot } from '../../poly/meshSnapshot'
import type { ModelVector } from '../../../content/types'
import type { SubdivisionBoundary } from './catmullClark'

/** Catmark limit vertex stencils on an all-quad one-ring, after uniform
 * finite creases have decayed. Infinite creases/boundaries use (4P+A+B)/6;
 * smooth valence n uses (n²P+4ΣedgeNeighbor+Σopposite)/(n(n+5)).
 * Corners stay fixed. UVs/topology remain unchanged; normals are rebuilt by
 * the caller from these positions, not analytic patch derivatives. No adaptive
 * patches/displacement. Official Sdc Catmark limit masks:
 * https://github.com/PixarAnimationStudios/OpenSubdiv/blob/release/opensubdiv/sdc/catmarkScheme.h */
export function limitVertexPositions(mesh: MeshSnapshot, boundary: SubdivisionBoundary, creases: ReadonlyMap<string, number>): MeshSnapshot {
  if (mesh.faces.some(face => face.corners.length !== 4)) throw new Error('Limit vertices require an all-quad cage. Increase Levels to at least 1.')
  if (Array.from(creases.values()).some(value => value > 0 && value < 10)) throw new Error('Limit vertices require decayed finite creases. Increase Levels or use infinite sharpness 10.')
  const positions = new Map(mesh.vertices.map(v => [v.id, v.position]))
  const edges = new Map(mesh.vertices.map(v => [v.id, [] as MeshEdge[]])), opposite = new Map(mesh.vertices.map(v => [v.id, [] as string[]]))
  for (const edge of mesh.edges) for (const id of edge.vertices) edges.get(id)!.push(edge)
  for (const face of mesh.faces) face.corners.forEach((c, i) => opposite.get(c.vertexId)!.push(face.corners[(i+2)%4].vertexId))
  const weighted = (points: readonly ModelVector[], weights: readonly number[]): ModelVector => points.reduce((p, v, i) =>
    ({ x: p.x+v.x*weights[i], y: p.y+v.y*weights[i], z: p.z+v.z*weights[i] }), { x: 0, y: 0, z: 0 })
  return { ...mesh, vertices: mesh.vertices.map(v => {
    const around = edges.get(v.id)!, across = opposite.get(v.id)!, n = around.length
    const sharp = around.filter(e => e.halfEdgeIds.length === 1 || (creases.get(e.id) ?? 0) >= 10)
    if (n === 2 && sharp.length < 2 || sharp.length > 2 || boundary === 'edgeAndCorner' && across.length === 1) return v
    const adjacent = (e: MeshEdge) => positions.get(e.vertices.find(id => id !== v.id)!)!
    const position = sharp.length === 2 ? weighted([v.position, ...sharp.map(adjacent)], [2/3, 1/6, 1/6])
      : weighted([v.position, ...around.map(adjacent), ...across.map(id => positions.get(id)!)],
        [n/(n+5), ...around.map(() => 4/(n*(n+5))), ...across.map(() => 1/(n*(n+5)))])
    return { ...v, position }
  }) }
}
