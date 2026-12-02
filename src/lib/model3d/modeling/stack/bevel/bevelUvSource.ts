import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { meshFaceSamples } from '../../poly/meshFaceSamples'
import type { PrimitiveUvSource } from '../../../uv/primitiveUvChannels'
import { uvEdgeId } from '../../../uv/uvTopology'
import { generatedPolyIds } from '../generatedPolyIds'
import type { bevelSupportFacets } from './bevelSupportFacets'

/** Sample each retained face's original piecewise-linear UV field at its new
 * contact vertices. Geometry remains welded; charts own independent points so
 * no old UV seam can accidentally merge. New strips use normalized edge and
 * circular-profile arclength; junctions use independent disk charts. Original
 * face IDs, corner pins, winding, pack rules/groups and channel headers survive.
 * All generated edges are explicit UV seams; old edge cuts no longer identify
 * edges and are replaced by these cuts. Existing packing groups may require
 * the UV editor's normal rebind after island boundaries change. Pure CPU. */
export function bevelUvSource(source: PrimitiveUvSource, before: MeshSnapshot, after: MeshSnapshot, stageId: string,
  support?: Pick<NonNullable<ReturnType<typeof bevelSupportFacets>>, 'faceParents' | 'cornerParents'>): PrimitiveUvSource {
  const positions = new Map(after.vertices.map(vertex => [vertex.id, vertex.position])), retained = new Set(before.faces.map(face => face.id))
  const weights = meshFaceSamples(before, after.faces.filter(face => retained.has(face.id)).flatMap(face => face.corners.map(corner => ({ id: corner.halfEdgeId, faceId: face.id, position: positions.get(corner.vertexId)! }))), 'Bevel')
  const seams = after.edges.map(edge => uvEdgeId(...edge.vertices))
  const children = new Map<string, string[]>()
  support?.faceParents.forEach((parent, id) => {
    const ids = children.get(parent) ?? []
    ids.push(id)
    children.set(parent, ids)
  })
  return { ...source, channels: source.channels.map(channel => {
    const ids = generatedPolyIds('poly-bevel-uv-v1', stageId, 'p', after.halfEdges.map(half => half.id), [], channel.id)
    const points: Record<string, readonly [number, number]> = {}, corners: Record<string, string> = {}
    for (const face of after.faces) for (const corner of face.corners) {
      const blend = weights.get(corner.halfEdgeId)
      const uv: readonly [number, number] = blend ? [0, 1].map(axis => blend.weights.reduce((sum, w, i) => sum + w * channel.points[channel.corners[support?.cornerParents.get(blend.corners[i]) ?? blend.corners[i]]][axis], 0)) as [number, number] : corner.uv
      const id = ids.get(corner.halfEdgeId)!; corners[corner.halfEdgeId] = id; points[id] = uv
    }
    if (Object.keys(channel.pins ?? {}).some(id => corners[id] === undefined))
      throw new Error('Bevel width removes a pinned source corner. Reduce Width.')
    const winding = support && channel.winding && { ...channel.winding, ...Object.fromEntries(Array.from(support.faceParents)
      .filter(([, parent]) => channel.winding![parent] !== undefined).map(([id, parent]) => [id, channel.winding![parent]])) }
    const packing = support && channel.packing && { ...channel.packing, rules: channel.packing.rules.map(rule =>
      ({ ...rule, faces: rule.faces.flatMap(id => [id, ...(children.get(id) ?? [])]) })) }
    return { ...channel, corners, points, seams, ...(channel.cuts && { cuts: seams }), ...(winding && { winding }), ...(packing && { packing }) }
  }) }
}
