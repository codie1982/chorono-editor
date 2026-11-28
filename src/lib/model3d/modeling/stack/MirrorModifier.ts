import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import type { ModelVector } from '../../content/types'
import { meshConnectivity } from '../poly/meshConnectivity'
import { editableMeshSnapshot } from '../poly/editableMeshSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { mirroredIds } from './mirroredIds'
import { duplicateReversedUvSource } from './duplicatedUvSource'

/** Plane x=offset in object-local metres. The original and reflected surfaces
 * remain separate, even for coincident points on the plane. */
export const defaultMirrorSettings = { offset: -1 } as const

/** Reflect a finite local-metre point around x=offset. Applying this numerical
 * map twice recovers the input within floating-point rounding. No mutation. */
export function reflectLocalX(point: ModelVector, offset: number): ModelVector {
  return { x: 2 * offset - point.x, y: point.y, z: point.z }
}

/** M01's first profile keeps the entire input and adds one local-X reflection.
 * Plane offset is signed metres. Copies receive stage/source-derived IDs,
 * reversed face loops, reflected custom normals, duplicated UV/slot data and
 * inherited hard masks. Tangent handedness is regenerated from final geometry.
 * No bisect, weld, clipping or cross-copy collision repair is performed.
 * Coincident/overlapping copies remain distinct geometry. Count/work/position
 * and UV budgets validate before returning; source is immutable throughout. */
export class MirrorModifier extends PolyModifier {
  readonly descriptor = { type: 'mirror', label: 'Mirror', category: 'Modeling',
    fields: [{ key: 'offset', label: 'Plane offset X', kind: 'number', unit: 'm', min: -1e5, max: 1e5, step: .1 }], addable: true } as const

  validate(): void {
    if (Object.keys(this.settings).length !== 1 || !Number.isFinite(this.settings.offset)
      || Math.abs(this.settings.offset as number) > 1e5) throw new Error('Mirror requires a finite local X plane offset within ±100000 m.')
  }

  protected evaluate(input: PolyStage): PolyStage {
    const source = input.mesh
    if (source.vertices.length * 2 > 8192 || source.faces.length * 2 > 8192 || source.halfEdges.length * 2 > 32768
      || source.faces.reduce((sum, face) => sum + face.corners.length ** 2, 0) * 2 > 2_000_000) throw new Error('Mirror output exceeds the editable mesh budget.')
    const ids = { vertices: mirroredIds(this.id, 'v', source.vertices.map(vertex => vertex.id)),
      faces: mirroredIds(this.id, 'f', source.faces.map(face => face.id)),
      corners: mirroredIds(this.id, 'h', source.halfEdges.map(corner => corner.id)),
      edges: mirroredIds(this.id, 'e', source.edges.map(edge => edge.id)) }
    const vertices = [...source.vertices, ...source.vertices.map(vertex => ({ id: ids.vertices.get(vertex.id)!, position: reflectLocalX(vertex.position, this.settings.offset as number) }))]
    const faces = [...source.faces, ...source.faces.map(face => {
      const corners = face.corners.map(corner => ({ ...corner, vertexId: ids.vertices.get(corner.vertexId)!, halfEdgeId: ids.corners.get(corner.halfEdgeId)!,
        normal: { x: -corner.normal.x, y: corner.normal.y, z: corner.normal.z } })).reverse()
      return { id: ids.faces.get(face.id)!, outerHalfEdgeId: corners[0].halfEdgeId, corners }
    })]
    const retained = [...source.edges, ...source.edges.map(edge => ({ id: ids.edges.get(edge.id)!,
      vertices: [ids.vertices.get(edge.vertices[0])!, ids.vertices.get(edge.vertices[1])!] as const, halfEdgeIds: [] }))]
    const mesh = { ...source, ...meshConnectivity(vertices, faces, retained) }
    editableMeshSnapshot({ version: 1, topologyRevision: 0, positionRevision: 0, attributeRevision: 0,
      vertices: vertices.map(({ id, position }) => ({ id, position })), faces, edges: mesh.edges.map(({ id, vertices }) => ({ id, vertices })) })
    const uv = duplicateReversedUvSource(input.uv, source, ids, this.id)
    assertPrimitiveUvSource(uv, mesh)
    const faceSlots = { ...input.faceSlots }
    for (const [face, slot] of Object.entries(input.faceSlots)) faceSlots[ids.faces.get(face)!] = slot
    const mask = input.mask === null ? null : [...input.mask, ...input.mask.map(id => ids.vertices.get(id)!)]
    return { mesh, uv, faceSlots, mask }
  }
}
