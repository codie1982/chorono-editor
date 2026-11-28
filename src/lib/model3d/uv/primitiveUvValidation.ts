import type { PrimitiveGeometry } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot, type MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { uvEdgeId } from './uvTopology'
import { uvPackingFaces } from './pack/uvPackingSource'
import { MODEL_UV_ATTRIBUTES, validUvChannelHeader, validUvPoint } from './modelUvChannels'
import type { PrimitiveUvSource } from './primitiveUvChannels'

const topologyByKind = new Map<PrimitiveGeometry['kind'], { owners: ReadonlyMap<string, string>; edges: ReadonlySet<string>; faces: ReadonlySet<string> }>()

/** Resolve the fixed v1 generator's corner ownership once per primitive kind.
 * Its topology is independent of dimensions and world placement. */
function uvSourceTopology(kind: PrimitiveGeometry['kind']) {
  const cached = topologyByKind.get(kind)
  if (cached) return cached
  const geometry = { kind, width: 1, height: 1, depth: 1, radius: 1 } as PrimitiveGeometry
  const mesh = primitiveMeshSnapshot(geometry)
  const topology = { owners: new Map(mesh.halfEdges.map(edge => [edge.id, edge.from])),
    edges: new Set(mesh.edges.map(edge => uvEdgeId(...edge.vertices))), faces: new Set(mesh.faces.map(face => face.id)) }
  topologyByKind.set(kind, topology)
  return topology
}

/** Reject nonfinite points, dangling or cross-geometric-vertex welds,
 * duplicate IDs and missing corners before publishing a draft or loading it. */
export function assertPrimitiveUvSource(source: PrimitiveUvSource, target: PrimitiveGeometry['kind'] | MeshSnapshot): void {
  if (!source || source.version !== 1 || !Array.isArray(source.channels) || source.channels.length < 1
    || source.channels.length > MODEL_UV_ATTRIBUTES.length) throw new Error('Invalid primitive UV source.')
  const { owners, edges, faces } = (typeof target === 'string' ? uvSourceTopology(target) : { owners: new Map(target.halfEdges.map(edge => [edge.id, edge.from])),
    edges: new Set(target.edges.map(edge => uvEdgeId(...edge.vertices))), faces: new Set(target.faces.map(face => face.id)) }), channelIds = new Set<string>(), sets = new Set<number>()
  for (const channel of source.channels) {
    if (!validUvChannelHeader(channel, channelIds, sets)
      || !channel.corners || typeof channel.corners !== 'object' || Array.isArray(channel.corners))
      throw new Error('Invalid primitive UV channel.')
    if ([...(channel.seams ?? []), ...(channel.cuts ?? [])].some(id => !edges.has(id))) throw new Error('A UV edge is missing from this primitive.')
    if (Object.keys(channel.pins ?? {}).some(id => !owners.has(id))) throw new Error('A UV pin is missing from this primitive.')
    if (Object.keys(channel.winding ?? {}).some(id => !faces.has(id))) throw new Error('A UV winding face is missing from this primitive.')
    if (uvPackingFaces(channel.packing).some(id => !faces.has(id))) throw new Error('A pack policy face is missing from this primitive.')
    const pointOwners = new Map<string, string>()
    const bindings = Object.entries(channel.corners)
    if (bindings.length !== owners.size) throw new Error('A primitive UV channel must cover every source corner.')
    for (const [corner, point] of bindings) {
      const owner = owners.get(corner)
      if (!owner || typeof point !== 'string' || !Object.hasOwn(channel.points, point)
        || pointOwners.has(point) && pointOwners.get(point) !== owner)
        throw new Error('Invalid UV corner ownership.')
      pointOwners.set(point, owner)
    }
    for (const [id, point] of Object.entries(channel.points)) {
      if (!/^p[0-9]+$/.test(id) || !pointOwners.has(id) || !validUvPoint(point))
        throw new Error('Invalid primitive UV point.')
    }
    channelIds.add(channel.id); sets.add(channel.set)
  }
  if (!sets.has(0)) throw new Error('A primitive keeps its UV0 channel.')
}

