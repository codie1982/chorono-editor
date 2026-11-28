import { objectMeshSnapshot } from '../modeling/poly/editableMesh'
import type { PrimitiveGeometry, PrimitiveObject } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot, type MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { uvEdgeId, type UvMeshFace } from './uvTopology'
import { partitionUvCorners, type UvCornerJoin, type UvCornerWriteOptions } from './uvCornerEdit'
import { uvPackingFaces } from './pack/uvPackingSource'

import { applyUvChannelEdit, patchUvEdges, patchUvWinding, MODEL_UV_ATTRIBUTES, validUvChannelHeader, validUvPoint, type ModelUvChannel, type ModelUvEdit, type UvEdgeEdit, type UvPin, type UvPoint } from './modelUvChannels'

/** Explicit face-corner ownership of a native primitive UV channel. */
export interface PrimitiveUvChannel extends ModelUvChannel {
  corners: Readonly<Record<string, string>>
}

export interface PrimitiveUvSource {
  version: 1
  channels: readonly PrimitiveUvChannel[]
}

export const DEFAULT_PRIMITIVE_UV_ID = 'uv_default'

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

/** Convert existing GLB-oriented primitive corners once on authoring.
 * One point per corner preserves existing seams, including coincident points.
 * A read alone leaves the scene in its original implicit representation. */
export function primitiveUvSource(object: PrimitiveObject, mesh: MeshSnapshot): PrimitiveUvSource {
  if (object.uv) return object.uv
  const corners: Record<string, string> = {}, points: Record<string, UvPoint> = {}
  let nextPoint = 0
  for (const face of mesh.faces) for (const corner of face.corners) {
    const id = `p${nextPoint++}`
    corners[corner.halfEdgeId] = id
    points[id] = [corner.uv[0], 1 - corner.uv[1]]
  }
  return { version: 1, channels: [{ id: DEFAULT_PRIMITIVE_UV_ID, name: 'UV0', set: 0, corners, points }] }
}

/** Apply and validate a fixed-topology UV command for a native primitive. */
export function editPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, edit: ModelUvEdit) {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const { channels, selected } = applyUvChannelEdit(source.channels, edit)
  const uv = { ...source, channels }
  assertPrimitiveUvSource(uv, object.editableMesh ? objectMeshSnapshot(object) : object.geometry.kind)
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

/** Write a detached coordinate/ownership patch to one native UV channel.
 * Shared points stay linked when all their corners move together. Partial
 * coordinate changes split only affected owners. The corner patch must cover
 * every member of an explicitly joined group. Source geometry is immutable. */
export function projectPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, channelId: string,
  projected: Readonly<Record<string, UvPoint>>, cuts: readonly string[] = [], pins?: Readonly<Record<string, UvPin>>,
  join?: UvCornerJoin, options?: UvCornerWriteOptions): PrimitiveObject {
  const channel = source.channels.find(item => item.id === channelId)
  if (!channel || object.frozen) throw new Error('Select an editable primitive UV channel.')
  const corners = { ...channel.corners }, points = { ...channel.points }
  const ids = Object.keys(projected)
  if (ids.some(id => !Object.hasOwn(corners, id))) throw new Error('The selected UV face is no longer available.')
  const changed = new Set(ids.map(id => corners[id]))
  const groups = new Map<string, string[]>()
  for (const [corner, point] of Object.entries(corners)) {
    if (!changed.has(point)) continue
    const list = groups.get(point) ?? []
    if (!groups.has(point)) groups.set(point, list)
    list.push(corner)
  }
  let nextId = Object.keys(points).reduce((largest, id) => Math.max(largest, Number(id.slice(1))), -1) + 1
  groups.forEach((members, id) => {
    partitionUvCorners(members, points[id], projected, options?.detach ?? false).forEach((part, index) => {
      const pointId = index === 0 ? id : `p${nextId++}`
      for (const corner of part.corners) corners[corner] = pointId
      points[pointId] = part.uv
    })
  })
  if (join?.groups.length) {
    for (const group of join.groups) {
      const point = corners[group[0]], uv = projected[group[0]]
      if (!point || !uv || group.some(id => !projected[id] || !corners[id])) throw new Error('A welded UV corner is unavailable.')
      for (const id of group) corners[id] = point
      points[point] = uv
    }
    const activePoints = new Set(Object.values(corners))
    for (const id of Object.keys(points)) if (!activePoints.has(id)) delete points[id]
  }
  const patched = patchUvEdges(patchUvEdges(channel, 'cut', cuts), 'close', join?.closeEdges ?? [])
  const entry = patchUvWinding({ ...patched, corners, points, ...(pins && { pins }), ...(options?.packing && { packing: options.packing }) }, options?.winding)
  const uv = { ...source, channels: source.channels.map(item => item === channel ? entry : item) }
  assertPrimitiveUvSource(uv, object.editableMesh ? objectMeshSnapshot(object) : object.geometry.kind)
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
  if (operation === 'cut') return projectPrimitiveUv(object, uv, channelId, corners, [], undefined, undefined, { detach: true })
  assertPrimitiveUvSource(uv, object.editableMesh ? objectMeshSnapshot(object) : object.geometry.kind)
  return { ...object, uv }
}
