import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import { bevelSupportFacets } from './bevel/bevelSupportFacets'
import { bevelOffsetCore } from './bevel/bevelOffsetCore'
import { bevelGeometry } from './bevel/bevelGeometry'
import { bevelUvSource } from './bevel/bevelUvSource'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { assertMeshSelfIntersectionFree } from '../poly/extrudeCollision'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'

export const defaultBevelSettings = { width: .05, segments: 1 } as const

/** M06 convex closed-object bevel. Width means rolling-ball radius, segments
 * 1–8 sample a circular edge profile. Planar face contacts stay fixed as
 * segments change; junction patches close each vertex. No hidden overlap clamp.
 * New normals are geometric/radial; UV charts and categorical slots transfer
 * explicitly. Hard masks inherit parent vertices, but never crop topology.
 * Disabled/zero-width stages preserve identity. Validation is atomic. */
export class BevelModifier extends PolyModifier {
  readonly descriptor = { type: 'bevel', label: 'Bevel', category: 'Modeling', fields: [
    { key: 'width', label: 'Width (radius)', kind: 'number', unit: 'm', min: 0, max: 1000, step: .01 },
    { key: 'segments', label: 'Segments', kind: 'number', min: 1, max: 8, step: 1 },
  ], addable: true } as const

  validate(): void {
    const { width, segments } = this.settings
    if (Object.keys(this.settings).sort().join(',') !== 'segments,width' || typeof width !== 'number' || !Number.isFinite(width) || width < 0 || width > 1000
      || !Number.isInteger(segments) || Number(segments) < 1 || Number(segments) > 8) throw new Error('Bevel requires radius 0–1000 m and integer segments 1–8.')
  }

  protected evaluate(input: PolyStage): PolyStage {
    const width = this.settings.width as number
    if (!width) return input
    const support = bevelSupportFacets(input.mesh, this.id)
    const core = support && bevelOffsetCore(support, width, this.id)
    const result = bevelGeometry(core?.mesh ?? input.mesh, width, this.settings.segments as number, this.id, core?.miterOrigins)
    const mesh = result.mesh
    meshSnapshotToEditableSource(mesh)
    const origin = mesh.vertices[0].position, diameter = Math.max(...mesh.vertices.map(({ position: p }) => Math.hypot(p.x - origin.x, p.y - origin.y, p.z - origin.z)))
    assertMeshSelfIntersectionFree(mesh, Math.max(1e-9, diameter * 1e-8), 'Bevel')
    const uv = bevelUvSource(input.uv, support?.mesh ?? input.mesh, mesh, this.id, support)
    assertPrimitiveUvSource(uv, mesh)
    const selected = input.mask && new Set(input.mask), faceSlots: Record<string, string> = {}
    for (const face of mesh.faces) {
      const parent = result.parents.get(face.id)!, slot = input.faceSlots[support?.faceParents.get(parent) ?? parent]
      if (slot) faceSlots[face.id] = slot
    }
    const mask = selected ? mesh.vertices.filter(vertex => {
      const parent = result.vertexParents.get(vertex.id)!
      return selected.has(core?.vertexParents.get(parent) ?? parent)
    }).map(vertex => vertex.id) : null
    return { mesh, uv, faceSlots, mask }
  }
}
