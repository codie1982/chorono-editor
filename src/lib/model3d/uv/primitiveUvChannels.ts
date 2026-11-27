import type { PrimitiveGeometry, PrimitiveObject } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot, type MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { uvEdgeId, type UvMeshFace } from './uvTopology'

import { applyUvChannelEdit, patchUvEdges, MODEL_UV_ATTRIBUTES, validUvChannelHeader, validUvPoint, type ModelUvChannel, type ModelUvEdit, type UvEdgeEdit, type UvPin, type UvPoint } from './modelUvChannels'

/** Explicit face-corner ownership of a native primitive UV channel. */
export interface PrimitiveUvChannel extends ModelUvChannel {
  corners: Readonly<Record<string, string>>
}

export interface PrimitiveUvSource {
  version: 1
  channels: readonly PrimitiveUvChannel[]
}

const topologyByKind = new Map<PrimitiveGeometry['kind'], { owners: ReadonlyMap<string, string>; edges: ReadonlySet<string> }>()

/** Resolve the fixed v1 generator's corner ownership once per primitive kind.
 * Its topology is independent of dimensions and world placement. */
function uvSourceTopology(kind: PrimitiveGeometry['kind']) {
  const cached = topologyByKind.get(kind)
  if (cached) return cached
  const geometry = { kind, width: 1, height: 1, depth: 1, radius: 1 } as PrimitiveGeometry
  const mesh = primitiveMeshSnapshot(geometry)
  const topology = { owners: new Map(mesh.halfEdges.map(edge => [edge.id, edge.from])),
    edges: new Set(mesh.edges.map(edge => uvEdgeId(...edge.vertices))) }
  topologyByKind.set(kind, topology)
  return topology
}

/** Reject nonfinite points, dangling or cross-geometric-vertex welds,
 * duplicate IDs and missing corners before publishing a draft or loading it. */
export function assertPrimitiveUvSource(source: PrimitiveUvSource, kind: PrimitiveGeometry['kind']): void {
  if (!source || source.version !== 1 || !Array.isArray(source.channels) || source.channels.length < 1
    || source.channels.length > MODEL_UV_ATTRIBUTES.length) throw new Error('Invalid primitive UV source.')
  const { owners, edges } = uvSourceTopology(kind), channelIds = new Set<string>(), sets = new Set<number>()
  for (const channel of source.channels) {
    if (!validUvChannelHeader(channel, channelIds, sets)
      || !channel.corners || typeof channel.corners !== 'object' || Array.isArray(channel.corners))
      throw new Error('Invalid primitive UV channel.')
    if ([...(channel.seams ?? []), ...(channel.cuts ?? [])].some(id => !edges.has(id))) throw new Error('A UV edge is missing from this primitive.')
    if (Object.keys(channel.pins ?? {}).some(id => !owners.has(id))) throw new Error('A UV pin is missing from this primitive.')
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

/** Apply and validate a fixed-topology UV command for a native primitive. */
export function editPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, edit: ModelUvEdit) {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const { channels, selected } = applyUvChannelEdit(source.channels, edit)
  const uv = { ...source, channels }
  assertPrimitiveUvSource(uv, object.geometry.kind)
  return { object: { ...object, uv }, selected }
}

/** Convert the native generator's logical polygons to rest-space projection inputs. */
export function primitiveUvProjectionFaces(mesh: MeshSnapshot): readonly UvMeshFace[] {
  const vertices = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  return mesh.faces.map(face => ({
    id: face.id,
    corners: face.corners.map(corner => {
      const { x, y, z } = vertices.get(corner.vertexId)!
      return { id: corner.halfEdgeId, vertexId: corner.vertexId, position: [x, y, z] }
    }),
  }))
}

/** Write selected native corner UVs. Split from any point that still has
 * an unselected owner. Preserve IDs for ordinary one-corner points. */
export function projectPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, channelId: string,
  projected: Readonly<Record<string, UvPoint>>, cuts: readonly string[] = [], pins?: Readonly<Record<string, UvPin>>): PrimitiveObject {
  const channel = source.channels.find(item => item.id === channelId)
  if (!channel || object.frozen) throw new Error('Select an editable primitive UV channel.')
  const corners = { ...channel.corners }, points = { ...channel.points }
  const unselected = new Set(Object.keys(corners).filter(id => !Object.hasOwn(projected, id)).map(id => corners[id]))
  const assigned = new Set<string>()
  let nextId = Math.max(-1, ...Object.keys(points).map(id => Number(id.slice(1)))) + 1
  for (const [id, uv] of Object.entries(projected)) {
    const oldId = corners[id]
    if (!oldId) throw new Error('The selected UV face is no longer available.')
    const pointId = unselected.has(oldId) || assigned.has(oldId) ? `p${nextId++}` : oldId
    assigned.add(oldId)
    corners[id] = pointId
    points[pointId] = uv
  }
  const uv = { ...source, channels: source.channels.map(item => item === channel ? { ...patchUvEdges(item, 'cut', cuts), corners, points, ...(pins && { pins }) } : item) }
  assertPrimitiveUvSource(uv, object.geometry.kind)
  return { ...object, uv }
}

/** Apply one seam or cut command to an editable primitive. Cut may duplicate
 * corner point ownership, while its coordinates and geometry stay fixed. */
export function editPrimitiveUvEdges(object: PrimitiveObject, source: PrimitiveUvSource, channelId: string, operation: UvEdgeEdit,
  edges: readonly string[], corners: Readonly<Record<string, UvPoint>>): PrimitiveObject {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const channel = source.channels.find(item => item.id === channelId)
  if (!channel) throw new Error('The UV channel no longer exists.')
  const patched = patchUvEdges(channel, operation, edges)
  if (patched === channel) return object
  const uv = { ...source, channels: source.channels.map(item => item === channel ? patched : item) }
  if (operation === 'cut') return projectPrimitiveUv(object, uv, channelId, corners)
  assertPrimitiveUvSource(uv, object.geometry.kind)
  return { ...object, uv }
}
