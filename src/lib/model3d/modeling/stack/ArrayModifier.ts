import { Vector3 } from 'three'
import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import type { MeshEdge, MeshFace, MeshVertex } from '../poly/meshSnapshot'
import { meshConnectivity } from '../poly/meshConnectivity'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { generatedPolyIds } from './generatedPolyIds'
import { duplicateUvSource } from './duplicatedUvSource'
import { assertModelArrayPattern, defaultModelArrayPattern, modelArrayFields, resolveModelArrayPattern } from '../object-tools/modelArrayPattern'

export const defaultArraySettings = { ...defaultModelArrayPattern }

/** M02 local-metre linear/radial Array using the same occurrence solver as
 * Object Array. Count includes unchanged source at index0; count1 is identity.
 * Each occurrence receives stable stage/index/source IDs and detached UV
 * charts/pack metadata with unchanged coordinates/winding and parent slots.
 * Hard mask membership repeats; topology never crops. No implicit merge/caps,
 * UV offset or collision repair. Copies can intentionally overlap. Realization
 * is bounded CPU output because the existing PolyStage contract requires mesh;
 * a later lazy-instance contract can replace this adapter without changing math.
 * Preflight count/validation work completes before geometry allocation. */
export class ArrayModifier extends PolyModifier {
  readonly descriptor = { type: 'array', label: 'Array', category: 'Modeling', fields: modelArrayFields, addable: true } as const
  validate(): void { assertModelArrayPattern(this.settings) }

  protected evaluate(input: PolyStage): PolyStage {
    const settings = this.settings; assertModelArrayPattern(settings)
    if (settings.count === 1) return input
    const source = input.mesh, count = settings.count
    if (source.vertices.length * count > 8192 || source.faces.length * count > 8192 || source.halfEdges.length * count > 32768
      || source.faces.reduce((sum, face) => sum + face.corners.length ** 2, 0) * count > 2_000_000) throw new Error('Array exceeds the editable mesh production budget.')
    const matrices = resolveModelArrayPattern(settings), vertices: MeshVertex[] = [...source.vertices], faces: MeshFace[] = [...source.faces], edges: MeshEdge[] = [...source.edges]
    let uv = input.uv
    const faceSlots = { ...input.faceSlots }, mask = input.mask && [...input.mask]
    for (let i = 1; i < count; i++) {
      const allocate = (prefix: string, roles: readonly string[], reserved: readonly string[]) => generatedPolyIds('poly-array-ids-v1', this.id, prefix, roles, reserved, String(i))
      const ids = { vertices: allocate('v', source.vertices.map(v => v.id), vertices.map(v => v.id)), faces: allocate('f', source.faces.map(f => f.id), faces.map(f => f.id)),
        corners: allocate('h', source.halfEdges.map(h => h.id), faces.flatMap(f => f.corners.map(c => c.halfEdgeId))), edges: allocate('e', source.edges.map(e => e.id), edges.map(e => e.id)) }
      const matrix = matrices[i]
      for (const vertex of source.vertices) {
        const p = vertex.position, q = new Vector3(p.x, p.y, p.z).applyMatrix4(matrix)
        vertices.push({ id: ids.vertices.get(vertex.id)!, position: { x: q.x, y: q.y, z: q.z } })
      }
      for (const face of source.faces) {
        const corners = face.corners.map(corner => {
          const n = corner.normal, q = new Vector3(n.x, n.y, n.z).transformDirection(matrix)
          return { ...corner, vertexId: ids.vertices.get(corner.vertexId)!, halfEdgeId: ids.corners.get(corner.halfEdgeId)!, normal: { x: q.x, y: q.y, z: q.z } }
        })
        faces.push({ id: ids.faces.get(face.id)!, outerHalfEdgeId: corners[0].halfEdgeId, corners })
        if (input.faceSlots[face.id]) faceSlots[ids.faces.get(face.id)!] = input.faceSlots[face.id]
      }
      edges.push(...source.edges.map(edge => ({ id: ids.edges.get(edge.id)!, vertices: edge.vertices.map(id => ids.vertices.get(id)!) as [string, string], halfEdgeIds: [] })))
      uv = duplicateUvSource(input.uv, source, ids, `${this.id}:${i}`, 'poly-array-uv-v1', false, uv)
      if (mask) mask.push(...input.mask!.map(id => ids.vertices.get(id)!))
    }
    const mesh = { ...source, ...meshConnectivity(vertices, faces, edges) }
    meshSnapshotToEditableSource(mesh); assertPrimitiveUvSource(uv, mesh)
    return { mesh, uv, faceSlots, mask }
  }
}
