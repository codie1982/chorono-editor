import { PolyModifier } from './PolyModifier'
import type { PolyStackContext, PolyStage } from './polyStackSource'
import { topologyFingerprint } from './contracts'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { subdivideTopology } from './subdivision/subdivisionTopology'
import { subdivisionNormals } from './subdivision/subdivisionNormals'
import { subdividedUvSource } from './subdivision/subdividedUvSource'
import { limitVertexPositions } from './subdivision/limitVertexPositions'
import type { SubdivisionBoundary } from './subdivision/catmullClark'

export interface SubdivisionSettings extends Readonly<Record<string, unknown>> {
  readonly levels: number
  readonly renderLevels?: number
  readonly surface?: 'cage' | 'limit'
  readonly boundary: SubdivisionBoundary
  readonly crease: number
  readonly edgeIds: readonly string[]
  readonly inputFingerprint: string
}

/** Shared source and Inspector bounds for the M16 viewport/render profiles. */
export const subdivisionFieldLimits = {
  levels: { min: 0, max: 4, step: 1, integer: true },
  crease: { min: 0, max: 10, step: .25 },
} as const

/** Absent renderLevels preserves the historical shared level. Render may refine
 * further from the same control mesh; surface limit projects final vertices. Uniform crease
 * sharpness applies only to explicitly captured input edges; 10 is infinite.
 * No crease targets means no topology binding. Boundary corners are vertices
 * with exactly one incident face, matching OpenSubdiv's edge-and-corner mode. */
export const defaultSubdivisionSettings: SubdivisionSettings = { levels: 1, boundary: 'edgeAndCorner', crease: 0, edgeIds: [], inputFingerprint: '' }

/** M16 uniform Catmull–Clark cage refinement in local metres. Each iteration
 * uses only its old mesh; a level-0/disabled stage is identity. Source remains
 * immutable and base-retained. Masks classify descendants conservatively:
 * old vertex membership survives, a new point is selected only if all parent
 * endpoints/corners are selected. Selection does not crop the surface.
 * Smooth cage normals replace custom normals; UVs refine independently and
 * face slots inherit parent identity. Output count/work/position/UV budgets
 * and manifold/simple-quad validity fail atomically before publication. */
export class SubdivisionModifier extends PolyModifier {
  readonly descriptor = { type: 'subdivision', label: 'Subdivision', category: 'Modeling', fields: [
    { key: 'levels', label: 'Levels', kind: 'number', ...subdivisionFieldLimits.levels },
    { key: 'boundary', label: 'Boundary', kind: 'select', options: [{ value: 'edgeOnly', label: 'Smooth boundary' }, { value: 'edgeAndCorner', label: 'Keep boundary corners' }] },
    { key: 'crease', label: 'Crease sharpness', kind: 'number', ...subdivisionFieldLimits.crease },
  ], addable: true } as const

  validate(): void {
    const { levels, renderLevels, surface, boundary, crease, edgeIds, inputFingerprint } = this.settings
    if (Object.keys(this.settings).some(key => !['levels', 'renderLevels', 'surface', 'boundary', 'crease', 'edgeIds', 'inputFingerprint'].includes(key))
      || typeof levels !== 'number' || !Number.isInteger(levels) || levels < subdivisionFieldLimits.levels.min || levels > subdivisionFieldLimits.levels.max || boundary !== 'edgeOnly' && boundary !== 'edgeAndCorner'
      || renderLevels !== undefined && (typeof renderLevels !== 'number' || !Number.isInteger(renderLevels) || renderLevels < (levels as number) || renderLevels > subdivisionFieldLimits.levels.max)
      || surface !== undefined && surface !== 'cage' && surface !== 'limit'
      || typeof crease !== 'number' || !Number.isFinite(crease) || crease < subdivisionFieldLimits.crease.min || crease > subdivisionFieldLimits.crease.max
      || !Array.isArray(edgeIds) || edgeIds.length > 16384 || edgeIds.some(id => typeof id !== 'string' || !id.length || id.length > 160) || new Set(edgeIds).size !== edgeIds.length
      || typeof inputFingerprint !== 'string' || inputFingerprint.length > 2_000_000) throw new Error('Subdivision requires integer Levels 0–4, render Levels ≥ viewport Levels, a cage/limit surface, boundary rule, crease sharpness 0–10 and explicit input edge IDs.')
  }

  /** Apply stage attributes at their authored viewport prefix, then refine
   * them for render. Disabled records keep exact identity and validate too. */
  execute(input: PolyStage, context: PolyStackContext): PolyStage {
    this.validate()
    return this.enabled ? this.evaluate(input, context) : input
  }

  protected evaluate(input: PolyStage, context: PolyStackContext): PolyStage {
    const { levels: viewportLevels, renderLevels, surface = 'cage', boundary, crease, edgeIds, inputFingerprint } = this.settings as SubdivisionSettings
    const levels = context.quality === 'render' ? renderLevels ?? viewportLevels : viewportLevels
    const edges = new Set(input.mesh.edges.map(edge => edge.id))
    if (edgeIds.length && (topologyFingerprint(input.mesh) !== inputFingerprint || edgeIds.some(id => !edges.has(id)))) throw new Error('Needs Rebind: Subdivision crease input topology changed. Recapture input edges.')
    let vertices = input.mesh.vertices.length, count = input.mesh.edges.length, faces = input.mesh.faces.length, corners = input.mesh.halfEdges.length
    for (let level = 0; level < levels; level++) {
      vertices += count + faces; count = 2 * count + corners; faces = corners; corners *= 4
      if (vertices > 8192 || faces > 8192 || corners > 32768 || faces * 16 > 2_000_000) throw new Error('Subdivision output exceeds the editable mesh budget. Reduce Levels.')
    }
    let result = viewportLevels === 0 ? this.applyOutputAttributes(input, context) : input, creases: ReadonlyMap<string, number> = new Map(edgeIds.map(id => [id, crease]))
    let domain = levels > viewportLevels && viewportLevels === 0 ? { mesh: result.mesh, parents: new Map(result.mesh.faces.map(f => [f.id, f.id])) } : undefined
    for (let level = 1; level <= levels; level++) {
      const step = subdivideTopology(result.mesh, this.id, level, boundary, creases)
      const mesh = subdivisionNormals(step.mesh, step.creases)
      meshSnapshotToEditableSource(mesh)
      const uv = subdividedUvSource(result.uv, result.mesh, step, this.id, level)
      assertPrimitiveUvSource(uv, mesh)
      const faceSlots = Object.fromEntries(Object.entries(result.faceSlots).flatMap(([face, slot]) => step.childFaces.get(face)!.map(id => [id, slot])))
      let mask: readonly string[] | null = null
      if (result.mask !== null) {
        const selected = new Set(result.mask)
        mask = [...result.mask, ...result.mesh.edges.filter(edge => edge.vertices.every(id => selected.has(id))).map(edge => step.edgePoints.get(edge.id)!),
          ...result.mesh.faces.filter(face => face.corners.every(corner => selected.has(corner.vertexId))).map(face => step.facePoints.get(face.id)!)]
      }
      if (domain) domain = { ...domain, parents: new Map(Array.from(step.childFaces).flatMap(([parent, children]) => children.map(child => [child, domain!.parents.get(parent)!]))) }
      result = { mesh, uv, faceSlots, mask }; creases = step.creases
      if (level === viewportLevels) {
        result = this.applyOutputAttributes(result, context)
        if (levels > viewportLevels) domain = { mesh: result.mesh, parents: new Map(result.mesh.faces.map(f => [f.id, f.id])) }
      }
    }
    if (surface === 'limit') {
      const mesh = subdivisionNormals(limitVertexPositions(result.mesh, boundary, creases), creases)
      meshSnapshotToEditableSource(mesh)
      result = { ...result, mesh }
    }
    return domain ? { ...result, faceDomain: domain } : result
  }
}
