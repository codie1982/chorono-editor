import { MathUtils, Quaternion, Vector3 } from 'three'
import { meshSoftWeightsForCoordinates, type MeshSoftSelection } from '@/lib/geometry/selection/softSelection'
import type { ModelVector } from '../../content/types'
import { meshElements, type MeshSnapshot } from './meshSnapshot'

export const defaultPolySoftSelection: MeshSoftSelection = { enabled: false, falloff: .4, pinch: 0, bubble: 0 }

const axes = ['x', 'y', 'z'] as const

/** Bind transient 3D weights to an edit cage. Influence is Euclidean in
 * object-local metres and restricted to selected connected face islands. */
export function polySoftWeights(mesh: MeshSnapshot, ids: readonly string[], settings: MeshSoftSelection) {
  if (!settings.enabled || !ids.length || ids.length === mesh.vertices.length) return undefined
  const faces = new Map(mesh.faces.map(face => [face.id, face]))
  const groups = new Map<string, number>()
  meshElements(mesh).forEach((island, index) => {
    for (const id of island) for (const corner of faces.get(id)!.corners) groups.set(corner.vertexId, index)
  })
  return meshSoftWeightsForCoordinates(mesh.vertices.map(vertex => vertex.id), ids, settings, 3,
    (index, axis) => mesh.vertices[index].position[axes[axis]], index => groups.get(mesh.vertices[index].id) ?? faces.size + index)
}

type VertexOffsets = { ids: readonly string[]; offsets: readonly ModelVector[] }

/** Scale an object-local translation by each admitted vertex weight. Without
 * a soft mask, keep the existing hard selection and complete translation. */
export function weightedPolyOffsets(hardIds: readonly string[], weights: ReadonlyMap<string, number> | undefined, offset: ModelVector): VertexOffsets {
  const ids = weights ? Array.from(weights.keys()) : hardIds
  return { ids, offsets: ids.map(id => {
    const weight = weights?.get(id) ?? 1
    return { x: offset.x * weight, y: offset.y * weight, z: offset.z * weight }
  }) }
}

/** Build sparse metre-space offsets for Rotate or Scale about the hard
 * selection pivot. Rotation takes degrees about a local unit axis. Axis scale
 * scales the projection onto that axis, with a missing axis for uniform scale.
 * Apply `p + w·(D(p) − p)` from the immutable gesture starting cage. */
export function transformPolyOffsets(mesh: MeshSnapshot, hardIds: readonly string[], weights: ReadonlyMap<string, number> | undefined,
  tool: 'rotate' | 'scale', pivot: ModelVector, direction: ModelVector | undefined, delta: number): VertexOffsets {
  const ids = weights ? Array.from(weights.keys()) : hardIds
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const axis = direction && new Vector3(direction.x, direction.y, direction.z).normalize()
  const rotation = tool === 'rotate' && axis && new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(delta))
  const relative = new Vector3(), next = new Vector3()
  const offsets = ids.map(id => {
    const p = positions.get(id)
    if (!p) throw new Error('Soft Selection requires the gesture’s starting mesh.')
    relative.set(p.x - pivot.x, p.y - pivot.y, p.z - pivot.z)
    const weight = weights?.get(id) ?? 1
    if (tool === 'rotate') {
      next.copy(relative)
      if (rotation) next.applyQuaternion(rotation)
      next.sub(relative).multiplyScalar(weight)
    } else if (axis) next.copy(axis).multiplyScalar(relative.dot(axis) * (delta - 1) * weight)
    else next.copy(relative).multiplyScalar((delta - 1) * weight)
    return { x: next.x, y: next.y, z: next.z }
  })
  return { ids, offsets }
}
