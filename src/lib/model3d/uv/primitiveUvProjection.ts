import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { patchUvEdges, patchUvWinding, type UvPin, type UvPoint } from './modelUvChannels'
import type { PrimitiveUvSource } from './primitiveUvChannels'
import { partitionUvCorners, type UvCornerJoin, type UvCornerWriteOptions } from './uvCornerEdit'
import type { UvMeshFace } from './uvTopology'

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

/** Publish a pure UV write against an existing channel. The caller validates
 * the result against its evaluated mesh and owns the transaction. */
export function patchPrimitiveUvSource(source: PrimitiveUvSource, channelId: string,
  projected: Readonly<Record<string, UvPoint>>, cuts: readonly string[] = [], pins?: Readonly<Record<string, UvPin>>,
  join?: UvCornerJoin, options?: UvCornerWriteOptions): PrimitiveUvSource {
  const channel = source.channels.find(item => item.id === channelId)
  if (!channel) throw new Error('Select an editable primitive UV channel.')
  if (!Object.keys(projected).length && !cuts.length && !pins && !join && !options?.winding && !options?.packing) return source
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
  return { ...source, channels: source.channels.map(item => item === channel ? entry : item) }
}
