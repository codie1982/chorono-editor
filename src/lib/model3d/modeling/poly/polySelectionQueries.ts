import { spatialDot, spatialLength, spatialScale, type SpatialVector } from '../../../geometry/math/spatialVector'
import { polyComponentIds, updatePolySelection, type PolySelectionMode } from './editSelection'
import { meshFaceAdjacency, type MeshSnapshot } from './meshSnapshot'
import { meshFaceAreaVector } from './meshTriangulation'

export type PolyVertexSelectionMatch = 'any' | 'all'

/** Convert logical vertices to edges or polygons. Any matches one incident
 * vertex and All requires every endpoint or corner. The result follows mesh
 * order and an empty or unknown input selects nothing. */
export function componentsByVertex(mesh: MeshSnapshot, vertexIds: readonly string[], mode: 'edge' | 'polygon',
  match: PolyVertexSelectionMatch): readonly string[] {
  const vertices = new Set(vertexIds)
  const matches = (ids: readonly string[]) => match === 'all'
    ? ids.every(id => vertices.has(id))
    : ids.some(id => vertices.has(id))
  return mode === 'edge'
    ? mesh.edges.filter(edge => matches(edge.vertices)).map(edge => edge.id)
    : mesh.faces.filter(face => matches(face.corners.map(corner => corner.vertexId))).map(face => face.id)
}

/** Invert across the current component domain in mesh order. Whole border
 * loops and elements stay whole when the input comes from Edit Mesh. */
export function invertPolySelection(mesh: MeshSnapshot, mode: Exclude<PolySelectionMode, 'object'>,
  ids: readonly string[]): readonly string[] {
  const selected = new Set(ids)
  return polyComponentIds(mesh, mode).filter(id => !selected.has(id))
}

/** Expand from each selected face across a shared manifold edge when the
 * local-space unit normals differ by at most the supplied angle in degrees.
 * Each step compares neighbouring faces. Zero or non-finite area blocks
 * traversal. The dot-product allowance absorbs floating-point rounding at
 * the exact angle limit. Seeds retain click order and new IDs use mesh order. */
export function facesByAngle(mesh: MeshSnapshot, ids: readonly string[], degrees: number): readonly string[] {
  if (!Number.isFinite(degrees) || degrees < 0 || degrees > 180) throw new Error('Selection angle must be between 0 and 180 degrees.')
  if (!ids.length) return ids
  const adjacent = meshFaceAdjacency(mesh)
  const seeds = ids.filter(id => adjacent.has(id))
  const seen = new Set(seeds), pending = Array.from(seen)
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const normals = new Map<string, SpatialVector>()
  for (const face of mesh.faces) {
    const { x, y, z } = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))
    const area: SpatialVector = [x, y, z]
    const length = spatialLength(area)
    if (Number.isFinite(length) && length > 0) normals.set(face.id, spatialScale(area, 1 / length))
  }
  const minDot = Math.cos(degrees * Math.PI / 180) - 8 * Number.EPSILON
  while (pending.length) {
    const id = pending.pop()!
    const direction = normals.get(id)
    if (!direction) continue
    for (const neighbour of Array.from(adjacent.get(id)!)) {
      if (seen.has(neighbour)) continue
      const normal = normals.get(neighbour)
      if (normal && spatialDot(direction, normal) >= minDot) {
        seen.add(neighbour)
        pending.push(neighbour)
      }
    }
  }
  return updatePolySelection(seeds, mesh.faces.filter(face => seen.has(face.id)).map(face => face.id), 'add')
}
