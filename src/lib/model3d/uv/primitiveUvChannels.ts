import { withPolyUv } from '../modeling/poly/editPolyActions'
import { meshUvSource } from './meshUvSource'
import { assertPrimitiveUvSource } from './primitiveUvValidation'
export { assertPrimitiveUvSource } from './primitiveUvValidation'
import { evaluatePolyObject, objectMeshSnapshot } from '../modeling/poly/editableMesh'
import type { PrimitiveObject } from '../modeling/poly/primitiveSource'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { UvMeshFace } from './uvTopology'
import { partitionUvCorners, type UvCornerJoin, type UvCornerWriteOptions } from './uvCornerEdit'

import { applyUvChannelEdit, patchUvEdges, patchUvWinding, type ModelUvChannel, type ModelUvEdit, type UvEdgeEdit, type UvPin, type UvPoint } from './modelUvChannels'

/** Explicit face-corner ownership of a native primitive UV channel. */
export interface PrimitiveUvChannel extends ModelUvChannel {
  corners: Readonly<Record<string, string>>
}

export interface PrimitiveUvSource {
  version: 1
  channels: readonly PrimitiveUvChannel[]
}

export { DEFAULT_PRIMITIVE_UV_ID } from './meshUvSource'

/** Resolve the final stage's explicit channels or the untouched generator UV0. */
export function primitiveUvSource(object: PrimitiveObject, mesh: MeshSnapshot): PrimitiveUvSource {
  return (object.editPoly || object.modifierStack) ? evaluatePolyObject(object).uv : object.uv ?? meshUvSource(mesh)
}

/** Apply and validate a fixed-topology UV command for a native primitive. */
export function editPrimitiveUv(object: PrimitiveObject, source: PrimitiveUvSource, edit: ModelUvEdit) {
  if (object.frozen) throw new Error('Select an editable primitive.')
  const { channels, selected } = applyUvChannelEdit(source.channels, edit)
  const uv = { ...source, channels }
  assertPrimitiveUvSource(uv, (object.editableMesh || object.editPoly || object.modifierStack) ? objectMeshSnapshot(object) : object.geometry.kind)
  return { object: withPolyUv(object, uv), selected }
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
  assertPrimitiveUvSource(uv, (object.editableMesh || object.editPoly || object.modifierStack) ? objectMeshSnapshot(object) : object.geometry.kind)
  return withPolyUv(object, uv)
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
  assertPrimitiveUvSource(uv, (object.editableMesh || object.editPoly || object.modifierStack) ? objectMeshSnapshot(object) : object.geometry.kind)
  return withPolyUv(object, uv)
}
