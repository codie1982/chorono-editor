import type { MeshSnapshot } from './meshSnapshot'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import { uvEdgeId } from '../../uv/uvTopology'
import { uvPackingFaces } from '../../uv/pack/uvPackingSource'

/** Retain existing face-corner UV ownership after deletion, merge or dissolve.
 * Optional geometric vertex remap moves seam/cut references, never UV points:
 * geometric Weld deliberately preserves separate corner UVs. Unused points and
 * winding entries of removed faces are pruned. A removed pin/packing target
 * rejects rather than silently discarding an authored constraint. No new
 * corners are admitted; use an interpolation converter when generating them.
 * Preserves channel metadata and all surviving point/corner IDs. Pure CPU. */
export function retainPolyUvCorners(source: PrimitiveUvSource, before: MeshSnapshot, after: MeshSnapshot, vertexMap: ReadonlyMap<string, string> = new Map()): PrimitiveUvSource {
  const faces = new Set(after.faces.map(face => face.id)), edgeIds = new Set(after.edges.map(edge => uvEdgeId(...edge.vertices)))
  const edges = new Map(before.edges.map(edge => [uvEdgeId(...edge.vertices), uvEdgeId(vertexMap.get(edge.vertices[0]) ?? edge.vertices[0], vertexMap.get(edge.vertices[1]) ?? edge.vertices[1])]))
  return { ...source, channels: source.channels.map(channel => {
    const corners = Object.fromEntries(after.halfEdges.map(half => [half.id, channel.corners[half.id]]))
    if (Object.values(corners).some(id => !id)) throw new Error('Retained UV conversion requires existing corner IDs.')
    if (Object.keys(channel.pins ?? {}).some(id => !Object.hasOwn(corners, id))) throw new Error('Unpin the removed corner before this topology operation.')
    if (uvPackingFaces(channel.packing).some(id => !faces.has(id))) throw new Error('Remove or rebind the affected packing rule/group before this topology operation.')
    const used = new Set(Object.values(corners)), points = Object.fromEntries(Object.entries(channel.points).filter(([id]) => used.has(id)))
    const remapEdges = (values: readonly string[]) => Array.from(new Set(values.map(id => edges.get(id)!).filter(id => edgeIds.has(id))))
    return { ...channel, corners, points,
      ...(channel.seams && { seams: remapEdges(channel.seams) }), ...(channel.cuts && { cuts: remapEdges(channel.cuts) }),
      ...(channel.winding && { winding: Object.fromEntries(Object.entries(channel.winding).filter(([id]) => faces.has(id))) }) }
  }) }
}
