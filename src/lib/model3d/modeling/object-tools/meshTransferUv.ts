import type { PrimitiveUvChannel, PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import { uvEdgeId } from '../../uv/uvTopology'
import { generatedPolyIds } from '../stack/generatedPolyIds'
import type { MeshSnapshot } from '../poly/meshSnapshot'

type MeshIds = { vertices: ReadonlyMap<string, string>; corners: ReadonlyMap<string, string>; faces: ReadonlyMap<string, string> }

/** Merge disjoint UV domains after Attach. Numeric UV sets are paired;
 * missing sets use that object's UV0. Source IDs are remapped, preserving
 * positions, pins, cuts, seams and winding. Conflicting channel image guides
 * or authored packing reject rather than dropping an owner's constraints. */
export function mergeAttachedUv(target: PrimitiveUvSource, source: PrimitiveUvSource, sourceMesh: MeshSnapshot,
  ids: MeshIds, operation: string): PrimitiveUvSource {
  const sets = Array.from(new Set([...target.channels, ...source.channels].map(channel => channel.set))).sort((a, b) => a - b)
  const a0 = target.channels.find(channel => channel.set === 0)!, b0 = source.channels.find(channel => channel.set === 0)!
  const edges = new Map(sourceMesh.edges.map(({ vertices: [a, b] }) => [uvEdgeId(a, b), uvEdgeId(ids.vertices.get(a)!, ids.vertices.get(b)!)]))
  const channelIds = new Set(target.channels.map(channel => channel.id))
  const channels = sets.map(set => {
    const a = target.channels.find(channel => channel.set === set), b = source.channels.find(channel => channel.set === set)
    const left = a ?? a0, right = b ?? b0, head = a ?? b!
    if (a?.textures?.length && b?.textures?.length && JSON.stringify(a.textures) !== JSON.stringify(b.textures))
      throw new Error('Attach requires matching UV image guides for shared UV sets.')
    let id = head.id
    if (!a && channelIds.has(id)) {
      let n = set
      while (channelIds.has(`uv_attach${n}`)) n++
      id = `uv_attach${n}`
    }
    channelIds.add(id)
    const points = generatedPolyIds('poly-attach-uv-v1', operation, 'p', Object.keys(right.points), Object.keys(left.points), String(set))
    const mapped = remapUvChannel(right, ids, points, edges)
    const textures = a?.textures?.length ? a.textures : b?.textures
    return { ...head, id, set,
      points: { ...left.points, ...mapped.points }, corners: { ...left.corners, ...mapped.corners },
      seams: Array.from(new Set([...(left.seams ?? []), ...(mapped.seams ?? [])])),
      cuts: Array.from(new Set([...(left.cuts ?? []), ...(mapped.cuts ?? [])])),
      pins: { ...left.pins, ...mapped.pins }, winding: { ...left.winding, ...mapped.winding },
      ...(textures && { textures }) } satisfies PrimitiveUvChannel
  })
  return { version: 1, channels }
}

/** Rename exactly the occupied source corner/point/edge/face records. */
function remapUvChannel(channel: PrimitiveUvChannel, ids: MeshIds, points: ReadonlyMap<string, string>, edges: ReadonlyMap<string, string>) {
  return {
    corners: Object.fromEntries(Object.entries(channel.corners).map(([h, p]) => [ids.corners.get(h)!, points.get(p)!])),
    points: Object.fromEntries(Object.entries(channel.points).map(([id, p]) => [points.get(id)!, p])),
    pins: Object.fromEntries(Object.entries(channel.pins ?? {}).map(([h, value]) => [ids.corners.get(h)!, value])),
    winding: Object.fromEntries(Object.entries(channel.winding ?? {}).map(([face, value]) => [ids.faces.get(face)!, value])),
    seams: channel.seams?.map(id => edges.get(id)!),
    cuts: channel.cuts?.map(id => edges.get(id)!),
  }
}
