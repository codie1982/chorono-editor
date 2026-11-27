import type { PrimitiveGeometry, PrimitiveObject } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot, type MeshSnapshot } from '../modeling/poly/meshSnapshot'

export type UvPoint = readonly [u: number, v: number]

export const MODEL_UV_ATTRIBUTES = ['uv', 'uv1', 'uv2', 'uv3'] as const
export const MAX_UV_COORDINATE = 4096

/** A mesh-local channel uses U-right/V-up coordinates. The stable set number
 * selects a render attribute independently of display order and channel name. */
export interface PrimitiveUvChannel {
  id: string
  name: string
  set: number
  corners: Readonly<Record<string, string>>
  points: Readonly<Record<string, UvPoint>>
}

export interface PrimitiveUvSource {
  version: 1
  channels: readonly PrimitiveUvChannel[]
}

const topologyByKind = new Map<PrimitiveGeometry['kind'], ReadonlyMap<string, string>>()

/** Resolve the fixed v1 generator's corner ownership once per primitive kind.
 * Its topology is independent of dimensions and world placement. */
function cornerOwners(kind: PrimitiveGeometry['kind']): ReadonlyMap<string, string> {
  const cached = topologyByKind.get(kind)
  if (cached) return cached
  const geometry = { kind, width: 1, height: 1, depth: 1, radius: 1 } as PrimitiveGeometry
  const owners = new Map(primitiveMeshSnapshot(geometry).halfEdges.map(edge => [edge.id, edge.from]))
  topologyByKind.set(kind, owners)
  return owners
}

/** Reject nonfinite points, dangling or cross-geometric-vertex welds,
 * duplicate IDs and missing corners before publishing a draft or loading it. */
export function assertPrimitiveUvSource(source: PrimitiveUvSource, kind: PrimitiveGeometry['kind']): void {
  if (!source || source.version !== 1 || !Array.isArray(source.channels) || source.channels.length < 1
    || source.channels.length > MODEL_UV_ATTRIBUTES.length) throw new Error('Invalid primitive UV source.')
  const owners = cornerOwners(kind), channelIds = new Set<string>(), sets = new Set<number>()
  for (const channel of source.channels) {
    if (!channel || typeof channel.id !== 'string' || !/^uv_[a-zA-Z0-9_]{1,60}$/.test(channel.id) || channelIds.has(channel.id)
      || typeof channel.name !== 'string' || !channel.name.trim() || channel.name.length > 60
      || !Number.isInteger(channel.set) || !MODEL_UV_ATTRIBUTES[channel.set] || sets.has(channel.set)
      || !channel.corners || typeof channel.corners !== 'object' || Array.isArray(channel.corners)
      || !channel.points || typeof channel.points !== 'object' || Array.isArray(channel.points))
      throw new Error('Invalid primitive UV channel.')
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
      if (!/^p[0-9]+$/.test(id) || !pointOwners.has(id) || !Array.isArray(point) || point.length !== 2
        || !point.every(value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_UV_COORDINATE))
        throw new Error('Invalid primitive UV point.')
    }
    channelIds.add(channel.id); sets.add(channel.set)
  }
  if (!sets.has(0)) throw new Error('A primitive keeps its UV0 channel.')
}

/** Convert existing GLB-oriented primitive corners once on authoring.
 * One point per corner preserves existing seams, including coincident points.
 * A read alone leaves the scene in its original implicit representation. */
export function primitiveUvSource(object: PrimitiveObject, mesh: MeshSnapshot): PrimitiveUvSource {
  if (object.uv) return object.uv
  const corners: Record<string, string> = {}, points: Record<string, UvPoint> = {}
  for (const face of mesh.faces) for (const corner of face.corners) {
    const id = `p${corner.halfEdgeId.slice(1)}`
    corners[corner.halfEdgeId] = id
    points[id] = [corner.uv[0], 1 - corner.uv[1]]
  }
  return { version: 1, channels: [{ id: 'uv_default', name: 'UV0', set: 0, corners, points }] }
}

export type PrimitiveUvEdit =
  | { kind: 'duplicate'; channelId: string; id: string }
  | { kind: 'rename'; channelId: string; name: string }
  | { kind: 'reorder'; channelId: string; offset: -1 | 1 }
  | { kind: 'point'; channelId: string; pointId: string; uv: UvPoint }

/** Run one fixed-topology UV command. The returned object is a new draft
 * value and the selected channel ID is local to the caller's inspector. */
export function editPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, edit: PrimitiveUvEdit) {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const channels = source.channels.slice(), index = channels.findIndex(channel => channel.id === edit.channelId)
  const channel = channels[index]
  if (!channel) throw new Error('The UV channel no longer exists.')
  let selected = channel.id
  switch (edit.kind) {
    case 'duplicate': {
      const set = MODEL_UV_ATTRIBUTES.findIndex((_, slot) => channels.every(channel => channel.set !== slot))
      if (set < 0) throw new Error('All four UV attribute slots are in use.')
      channels.push({ ...structuredClone(channel), id: edit.id, name: `UV${set}`, set })
      selected = edit.id
      break
    }
    case 'rename':
      channels[index] = { ...channel, name: edit.name.trim() }
      break
    case 'reorder': {
      const target = channels[index + edit.offset]
      if (!target) return { object, selected }
      channels[index + edit.offset] = channel
      channels[index] = target
      break
    }
    case 'point':
      if (!Object.hasOwn(channel.points, edit.pointId)) throw new Error('The UV point no longer exists.')
      channels[index] = { ...channel, points: { ...channel.points, [edit.pointId]: [...edit.uv] } }
      break
  }
  const uv = { ...source, channels }
  assertPrimitiveUvSource(uv, object.geometry.kind)
  return { object: { ...object, uv }, selected }
}
