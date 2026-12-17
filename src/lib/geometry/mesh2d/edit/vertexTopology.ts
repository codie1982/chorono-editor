import type { Vec2 } from '../../CoordinateSystem'
import type { Mesh2DGeometry } from '../../../types/mesh2d'
import { Mesh2DBoundaryRingExtractor } from '../Mesh2DBoundaryRingExtractor'
import { assertSimpleRing, closedSegmentsMeet, ringContacts } from '../../planar/contours'
import type { MeshEditFace } from '../selection/MeshFaceTopology'
import type { MeshTopologyEdit } from './topologyEdit'
import { meshVertexWelds } from './vertexWeld'

export interface EditBuffers {
  ids: string[]
  positions: number[]
  uvs: number[]
  removed: Set<string>
  added: number[][]
}

const topologyEpsilon = 1e-8
const point = (xy: readonly number[], index: number): Vec2 => ({ x: xy[2 * index], y: xy[2 * index + 1] })
const turn = (a: Vec2, b: Vec2, c: Vec2) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Retarget the selected vertices and rebuild only their incident faces.
 * An averaged Weld keeps the first stable ID. Target Weld preserves the
 * target position and UV. Duplicate or inverted faces fail shared admission. */
function weld(input: Mesh2DGeometry, faces: readonly MeshEditFace[], edit: MeshTopologyEdit, buffers: EditBuffers) {
  const remap = new Map<number, number>()
  const neighbors = new Map<number, Set<number>>()
  for (const face of faces) face.vertices.forEach((a, index, vertices) => {
    const b = vertices[(index + 1) % vertices.length]
    for (const [from, to] of [[a, b], [b, a]]) {
      const adjacent = neighbors.get(from)
      if (adjacent) adjacent.add(to)
      else neighbors.set(from, new Set([to]))
    }
  })
  for (const { keep, members } of meshVertexWelds(input, edit)) {
    const group = new Set(members), uv = point(input.uvs, keep)
    const visited = new Set(members.filter(vertex => {
      const other = point(input.uvs, vertex)
      return Math.hypot(uv.x - other.x, uv.y - other.y) <= 1e-6
    }))
    // Set.forEach also visits newly added vertices, so this walks each group's logical edges once.
    visited.forEach(vertex => {
      neighbors.get(vertex)?.forEach(neighbor => {
        if (group.has(neighbor)) visited.add(neighbor)
      })
    })
    if (visited.size < group.size) throw new Error('These vertices have different UVs across a seam.')
    for (const vertex of members) if (vertex !== keep) remap.set(vertex, keep)
    if (edit.kind !== 'targetWeld') {
      for (const buffer of [buffers.positions, buffers.uvs]) {
        buffer[2 * keep] = members.reduce((sum, index) => sum + buffer[2 * index], 0) / members.length
        buffer[2 * keep + 1] = members.reduce((sum, index) => sum + buffer[2 * index + 1], 0) / members.length
      }
    }
  }
  for (const face of faces) {
    if (!face.vertices.some(vertex => remap.has(vertex))) continue
    buffers.removed.add(face.id)
    const mapped = face.vertices.map(vertex => remap.get(vertex) ?? vertex)
    const cell = mapped.filter((vertex, index) => vertex !== mapped[(index + 1) % mapped.length])
    if (new Set(cell).size !== cell.length) throw new Error('Weld would fold a face over itself.')
    if (cell.length >= 3) buffers.added.push(cell)
  }
}

/** Resolve a selected boundary vertex using the ring's material-facing order.
 * Outer and hole rings both put the existing filled region on the same side. */
function boundaryCorner(input: Mesh2DGeometry, id: string) {
  const vertex = input.topology.vertexIds.indexOf(id)
  const rings = new Mesh2DBoundaryRingExtractor().extract(input)
  const ring = rings.find(item => item.vertexIndices.includes(vertex))
  if (!ring) throw new Error('Select one vertex on a mesh boundary.')
  const indices = ring.vertexIndices, index = indices.indexOf(vertex)
  return { vertex, before: indices[(index + indices.length - 1) % indices.length], after: indices[(index + 1) % indices.length], rings }
}

/** Extend the silhouette at a boundary vertex in the direction of the
 * outward bisector, adding two triangles. Extend the UV field affinely from
 * the two incident boundary directions. Distances are local composition px. */
function extrude(input: Mesh2DGeometry, corner: ReturnType<typeof boundaryCorner>, distance: number, id: string, buffers: EditBuffers) {
  const { vertex, before, after, rings } = corner
  const a = point(input.positions, before), p = point(input.positions, vertex), b = point(input.positions, after)
  const u = { x: p.x - a.x, y: p.y - a.y }, v = { x: b.x - p.x, y: b.y - p.y }
  const la = Math.hypot(u.x, u.y), lb = Math.hypot(v.x, v.y)
  const nx = u.y / la + v.y / lb, ny = -u.x / la - v.x / lb
  const length = Math.hypot(nx, ny)
  const determinant = u.x * v.y - u.y * v.x
  if (length <= 1e-9 || Math.abs(determinant) <= topologyEpsilon)
    throw new Error('Extrude needs a corner with two non-collinear boundary edges.')
  const dx = nx * distance / length, dy = ny * distance / length
  const tip = { x: p.x + dx, y: p.y + dy }
  if (turn(a, tip, p) <= topologyEpsilon || turn(p, tip, b) <= topologyEpsilon)
    throw new Error('Extrude would reverse a boundary face.')
  for (const ring of rings) ring.vertexIndices.forEach((c, i) => {
    const d = ring.vertexIndices[(i + 1) % ring.vertexIndices.length]
    if (c === vertex || d === vertex) return
    const first = ring.points[i], second = ring.points[(i + 1) % ring.points.length]
    for (const [start, startPoint] of [[before, a], [after, b]] as const) {
      if (c !== start && d !== start && closedSegmentsMeet(startPoint, tip, first, second))
        throw new Error('Extrude reaches another boundary. Reduce the distance.')
    }
  })
  const firstWeight = (dx * v.y - dy * v.x) / determinant
  const secondWeight = (u.x * dy - u.y * dx) / determinant
  const uv = point(input.uvs, vertex), uvA = point(input.uvs, before), uvB = point(input.uvs, after)
  const next = buffers.ids.length
  buffers.ids.push(id)
  buffers.positions.push(tip.x, tip.y)
  buffers.uvs.push(uv.x + firstWeight * (uv.x - uvA.x) + secondWeight * (uvB.x - uv.x),
    uv.y + firstWeight * (uv.y - uvA.y) + secondWeight * (uvB.y - uv.y))
  buffers.added.push([before, next, vertex], [vertex, next, after])
}

/** Cut a convex boundary corner by an equal distance along both edges. Split
 * every incident triangle at that line so deformed UV interpolation survives. */
function chamfer(input: Mesh2DGeometry, faces: readonly MeshEditFace[], corner: ReturnType<typeof boundaryCorner>, distance: number, id: string, buffers: EditBuffers) {
  const { vertex, before, after } = corner
  const p = point(input.positions, vertex), a = point(input.positions, before), b = point(input.positions, after)
  if (turn(a, p, b) <= topologyEpsilon) throw new Error('Chamfer needs a convex boundary corner.')
  const tA = distance / Math.hypot(a.x - p.x, a.y - p.y), tB = distance / Math.hypot(b.x - p.x, b.y - p.y)
  if (tA >= 1 || tB >= 1) throw new Error('Chamfer exceeds an adjacent edge.')
  const first = { x: p.x + (a.x - p.x) * tA, y: p.y + (a.y - p.y) * tA }
  const second = { x: p.x + (b.x - p.x) * tB, y: p.y + (b.y - p.y) * tB }
  const anchorSide = turn(first, second, p), cuts = new Map<number, number>()
  const cut = (neighbor: number) => {
    const known = cuts.get(neighbor)
    if (known !== undefined) return known
    const side = turn(first, second, point(input.positions, neighbor))
    if (side <= topologyEpsilon) throw new Error('Chamfer crosses a neighboring vertex. Reduce the distance.')
    const t = anchorSide / (anchorSide - side), index = buffers.ids.length, newId = `${id}:${neighbor}`
    if (buffers.ids.includes(newId)) throw new Error('Chamfer vertex already exists.')
    buffers.ids.push(newId)
    for (const buffer of [buffers.positions, buffers.uvs]) {
      const from = point(buffer, vertex), to = point(buffer, neighbor)
      buffer.push(from.x + t * (to.x - from.x), from.y + t * (to.y - from.y))
    }
    cuts.set(neighbor, index)
    return index
  }
  for (const face of faces) {
    const [i,j,k,l] = face.vertices
    if (!face.vertices.includes(vertex)) continue
    buffers.removed.add(face.id)
    for (const tri of l === undefined ? [[i,j,k]] : [[i,j,k],[i,k,l]]) {
      const index = tri.indexOf(vertex)
      if (index === -1) buffers.added.push(tri)
      else {
        const next = tri[(index + 1) % 3], previous = tri[(index + 2) % 3]
        buffers.added.push([cut(next), next, previous, cut(previous)])
      }
    }
  }
}

/** Extend the existing topology transaction with vertex tools. Replayed edits
 * receive the same stable ID seed and run the same geometry checks as authoring. */
export function editMeshVertices(input: Mesh2DGeometry, faces: readonly MeshEditFace[], edit: MeshTopologyEdit, buffers: EditBuffers): void {
  if (edit.kind === 'collapseVertices') {
    const [a,b] = edit.ids.map(id => buffers.ids.indexOf(id))
    if (edit.ids.length !== 2 || !faces.some(face => face.vertices.some((v,i,loop) =>
      v === a && (loop[(i+1)%loop.length] === b || loop[(i+loop.length-1)%loop.length] === b))))
      throw new Error('Collapse requires two vertices sharing a logical edge.')
    return weld(input, faces, edit, buffers)
  }
  if (edit.kind === 'weldVertices' || edit.kind === 'targetWeld') return weld(input, faces, edit, buffers)
  const { distance, vertexId } = edit
  if (edit.ids.length !== 1) throw new Error('Select one vertex on a mesh boundary.')
  if (distance === undefined || !Number.isFinite(distance) || distance <= 0 || distance > 1e6 || !vertexId || buffers.ids.includes(vertexId))
    throw new Error('Use a positive distance and a fresh vertex ID.')
  const corner = boundaryCorner(input, edit.ids[0])
  if (edit.kind === 'extrudeVertex') extrude(input, corner, distance, vertexId, buffers)
  else chamfer(input, faces, corner, distance, vertexId, buffers)
}

/** Boundary rings from the existing parser must also be simple and separated
 * in XY. This catches crossings introduced by welds and corner edits. */
export function assertEditedVertexBoundary(geometry: Mesh2DGeometry): void {
  const rings = new Mesh2DBoundaryRingExtractor().extract(geometry)
  rings.forEach((ring, index) => {
    assertSimpleRing(ring.points)
    for (let next = index + 1; next < rings.length; next++)
      if (ringContacts(ring.points, rings[next].points))
        throw new Error('The edit makes mesh boundaries overlap.')
  })
}
