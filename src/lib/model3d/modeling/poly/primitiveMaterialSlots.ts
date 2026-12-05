import { evaluatePolyObject } from './evaluatePolyObject'
import { withPolyFaceSlots } from './editPolyActions'
import type { Model3DData } from '../../types'
import { primitiveSurfaceDefaults, type PbrSurface } from '../../material/pbrSurface'
import { primitiveFaceCount } from './meshSnapshot'
import type { ModelModelingSource, PrimitiveGeometry, PrimitiveObject } from './primitiveSource'

export interface PrimitiveMaterialAsset { name: string; surface: PbrSurface }
export const primitiveMaterialAssetId = /^pbr_[a-z0-9]{1,64}$/
export const primitiveMaterialSlotId = /^(base|slot_[a-z0-9]{1,64})$/

/** Check IDs of logical faces in the current primitive generator. */
export function validPrimitiveFaceId(source: PrimitiveGeometry['kind'] | PrimitiveObject, id: string): boolean {
  if (typeof source !== 'string' && (source.editPoly || source.modifierStack)) return evaluatePolyObject(source).mesh.faces.some(face => face.id === id)
  if (typeof source !== 'string' && source.editableMesh) return source.editableMesh.faces.some(face => face.id === id)
  const geometry = typeof source === 'string' ? undefined : source.geometry
  const segments = geometry && 'radialSegments' in geometry ? geometry.radialSegments : undefined
  const kind = typeof source === 'string' ? source : source.geometry.kind
  return /^f(0|[1-9]\d*)$/.test(id) && Number(id.slice(1)) < primitiveFaceCount(kind, segments)
}

/** Resolve a validated local slot or the primitive's original PBR surface.
 * Older primitives retain their own color, options and plane-sidedness. */
export function primitiveSlotSurface(modeling: ModelModelingSource | undefined, object: PrimitiveObject, slotId: string): PbrSurface {
  const id = object.materialSlots?.[slotId]
  const surface = id ? modeling?.materials?.[id]?.surface : undefined
  if (surface) return surface
  return { ...primitiveSurfaceDefaults, ...object.material, color: object.color,
    doubleSided: object.material?.doubleSided ?? object.geometry.kind === 'plane' }
}

export type PrimitiveMaterialScope = { slotId: string } | { faceIds: readonly string[] }
export type PrimitiveMaterialEdit = { kind: 'assign'; id: string } | { kind: 'surface' }
  | { kind: 'new' | 'unique'; id: string; name: string }

/** Assign one slot or a set of logical faces. New materials and Make Unique
 * are committed with the binding in one immutable source edit. Unassigned
 * faces use base. Selection, vertices and UV data are unchanged. */
export function editPrimitiveMaterial(data: Model3DData, objectId: string, scope: PrimitiveMaterialScope,
  edit: PrimitiveMaterialEdit): { data: Model3DData; slotId: string } {
  const modeling = data.modeling
  const object = modeling?.objects.find(item => item.id === objectId)
  if (!modeling || !object || object.frozen) throw new Error('Select an editable primitive.')
  const slotScope = 'slotId' in scope
  if (slotScope && scope.slotId !== 'base' && !object.materialSlots?.[scope.slotId]) throw new Error('The selected material slot is missing.')
  if (!slotScope && (!scope.faceIds.length || scope.faceIds.some(id => !validPrimitiveFaceId(object, id))))
    throw new Error('Select faces on the current primitive.')
  let materials = modeling.materials
  const materialSlots = { ...object.materialSlots }
  const faceSlots = { ...evaluatePolyObject(object).faceSlots }
  if (edit.kind === 'assign' && !materials?.[edit.id]) throw new Error('The selected material is missing.')
  if (edit.kind === 'new' || edit.kind === 'unique') {
    if (!primitiveMaterialAssetId.test(edit.id) || materials?.[edit.id]) throw new Error('This material ID is unavailable.')
    const base = slotScope ? scope.slotId : faceSlots[scope.faceIds[0]] ?? 'base'
    const surface = edit.kind === 'unique' ? structuredClone(primitiveSlotSurface(modeling, object, base))
      : { ...primitiveSurfaceDefaults, color: '#ce6d32', doubleSided: object.geometry.kind === 'plane' }
    materials = { ...materials, [edit.id]: { name: edit.name, surface } }
  }
  let slotId: string
  if (slotScope) {
    slotId = scope.slotId
    if (edit.kind === 'surface') {
      if (slotId !== 'base') throw new Error('Choose a material for this face slot.')
      delete materialSlots.base
    } else materialSlots[slotId] = edit.id
  } else {
    if (edit.kind === 'surface' || materialSlots.base === edit.id) slotId = 'base'
    else {
      slotId = Object.keys(materialSlots).find(key => materialSlots[key] === edit.id) ?? availableSlotId(materialSlots)
      materialSlots[slotId] = edit.id
    }
    for (const id of scope.faceIds) {
      if (slotId === 'base') delete faceSlots[id]
      else faceSlots[id] = slotId
    }
  }
  const objects = modeling.objects.map(item => item === object ? { ...withPolyFaceSlots(object, faceSlots), materialSlots } : item)
  return { data: { ...data, modeling: { ...modeling, objects, ...(materials ? { materials } : {}) } }, slotId }
}

/** Allocate the first free local slot without renumbering any prior slot. */
function availableSlotId(slots: Record<string, string>): string {
  let index = 1
  while (slots[`slot_${index}`]) index++
  return `slot_${index}`
}
