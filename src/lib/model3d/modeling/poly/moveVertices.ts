import type { ModelVector } from '../../content/types'
import type { PolyStage } from '../stack/polyStackSource'
import { editableMeshSnapshot } from './editableMeshSource'
import { meshFaceAreaVector } from './meshTriangulation'

/** Translate stable logical vertex IDs in object-local metres. Preserve
 * connectivity, UVs, materials and the input selection mask. Partially moved
 * faces receive a new flat normal. The ordinary editable mesh validator
 * admits nonplanar quads and rejects degenerate or unsupported faces. */
export function moveVertices(input: PolyStage, ids: readonly string[], offsets: readonly ModelVector[]): PolyStage {
  const deltas = new Map(ids.map((id, index) => [id, offsets[index]]))
  const changed = new Set<string>()
  const vertices = input.mesh.vertices.map(vertex => {
    const delta = deltas.get(vertex.id)
    if (!delta || (!delta.x && !delta.y && !delta.z)) return vertex
    changed.add(vertex.id)
    const p = vertex.position
    return { ...vertex, position: { x: p.x + delta.x, y: p.y + delta.y, z: p.z + delta.z } }
  })
  const positions = new Map(vertices.map(vertex => [vertex.id, vertex.position]))
  if (ids.some(id => !positions.has(id))) throw new Error('Select vertices on the current mesh.')
  if (!changed.size) return input
  const faces = input.mesh.faces.map(face => {
    const moved = face.corners.filter(corner => changed.has(corner.vertexId))
    if (!moved.length) return face
    const first = deltas.get(moved[0].vertexId)!
    if (moved.length === face.corners.length && moved.every(({ vertexId }) => {
      const delta = deltas.get(vertexId)!
      return delta.x === first.x && delta.y === first.y && delta.z === first.z
    })) return face
    const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!))
    const length = Math.hypot(area.x, area.y, area.z)
    if (length < 1e-12) throw new Error('Moving these vertices collapses a face.')
    const normal = { x: area.x / length, y: area.y / length, z: area.z / length }
    return { ...face, corners: face.corners.map(corner => ({ ...corner, normal })) }
  })
  const { edges } = input.mesh
  const mesh = editableMeshSnapshot({ version: 1, topologyRevision: 0, positionRevision: 0, attributeRevision: 0,
    vertices: vertices.map(({ id, position }) => ({ id, position })), faces, edges: edges.map(({ id, vertices }) => ({ id, vertices })) })
  return { ...input, mesh: { ...input.mesh, ...mesh } }
}
