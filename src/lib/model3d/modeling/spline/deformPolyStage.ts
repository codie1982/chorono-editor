import { Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { PolyStage } from '../stack/polyStackSource'
import { meshFaceAreaVector } from '../poly/meshTriangulation'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { assertMeshSelfIntersectionFree } from '../poly/extrudeCollision'

/** Fixed-topology local-metre deformation shared by Bend/Path and early Skin.
 * Always samples immutable rest/input positions once. Hard mask blends0/1;
 * UV0–UV3/materials/IDs remain unchanged. Normals are rebuilt flat from deformed
 * surface, deliberately replacing custom normals; tangents/bounds derive later.
 * Invalid face collapse, topology and self-intersection reject atomically.
 * Nonplanar simple quads use the existing deterministic render triangulation. */
export function deformPolyStage(input: PolyStage, map: (p: ModelVector, id: string) => ModelVector, label: string): PolyStage {
  const selected = input.mask && new Set(input.mask)
  if (selected?.size === 0) return input
  const vertices = input.mesh.vertices.map(vertex => selected && !selected.has(vertex.id) ? vertex : { ...vertex, position: map(vertex.position, vertex.id) })
  if (vertices.every((v, i) => { const p = input.mesh.vertices[i].position; return p.x === v.position.x && p.y === v.position.y && p.z === v.position.z })) return input
  const positions = new Map(vertices.map(v => [v.id, v.position]))
  const faces = input.mesh.faces.map(face => {
    const n = meshFaceAreaVector(face.corners.map(c => positions.get(c.vertexId)!)), normal = new Vector3(n.x, n.y, n.z)
    if (normal.length() < 1e-12) throw new Error(`${label} collapses a face.`)
    normal.normalize()
    return { ...face, corners: face.corners.map(corner => ({ ...corner, normal: { x: normal.x, y: normal.y, z: normal.z } })) }
  })
  const mesh = { ...input.mesh, vertices, faces }
  meshSnapshotToEditableSource(mesh); assertMeshSelfIntersectionFree(mesh, 1e-8, label)
  return { ...input, mesh }
}
