import type { Model3DData } from '../../types'
import { assertModelingSource, updatePrimitive, type PrimitiveObject } from './primitiveSource'
import { assertPrimitiveSegments, primitiveSegmentValue, type PrimitiveSegmentAxis } from './primitiveSegments'

/** Explain when editing the generator would invalidate authored topology.
 * Whole-object assignments and procedural modifiers without captured IDs can
 * follow a regenerated mesh. Reference clones follow their authored source. */
export function primitiveSegmentChangeReason(data: Model3DData, object: PrimitiveObject): string | undefined {
  if (object.frozen) return 'Unfreeze this primitive to change its segments.'
  if (object.referenceOf) return 'Change the segments on the reference source.'
  if (object.editableMesh) return 'This object uses an editable mesh.'
  if (object.uv || Object.keys(object.faceSlots ?? {}).length)
    return 'This primitive has edited UVs or face materials tied to its current segments.'
  const stack = object.modifierStack
  if (object.editPoly || stack?.baseMask || Object.keys(stack?.outputs ?? {}).length ||
    stack?.modifiers.some(({ type, settings }) => type === 'editPoly' || type === 'select' || type === 'skin'
      || type === 'uvwMap' && settings.scope !== undefined || type === 'mirror' && settings.clipping !== undefined
      || type === 'optimize' && Array.isArray(settings.faceIds) && settings.faceIds.length > 0
      || type === 'subdivision' && Array.isArray(settings.edgeIds) && settings.edgeIds.length > 0))
    return 'This primitive has modifier selections, Skin, or output edits tied to its current segments.'
  if (data.textureSets?.sets.some(set => {
    const target = set.assignment
    return target.kind === 'primitive' && (target.objectId === object.id
      || data.modeling?.objects.some(candidate => candidate.id === target.objectId && candidate.referenceOf === object.id))
      && !!(set.layers?.length || set.normalBakes?.length || set.aoBakes?.length || set.reprojections?.length || set.baseColorDocument)
  })) return 'This primitive has texture edits or bakes tied to its current segments.'
}

/** Change a single integer source count as one immutable draft edit.
 * Reject unsupported axes, budget overflow and stale/incompatible bindings
 * before returning the candidate. Existing procedural modifiers are evaluated
 * with the new topology using the normal source validation path. Legacy radial
 * records retain their generator and source field; other axes are rejected. */
export function changePrimitiveSegments(data: Model3DData, objectId: string, axis: PrimitiveSegmentAxis, count: number): Model3DData {
  const object = data.modeling?.objects.find(candidate => candidate.id === objectId)
  if (!object) throw new Error('The primitive no longer exists.')
  if (primitiveSegmentValue(object.geometry, axis) === count) return data
  const reason = primitiveSegmentChangeReason(data, object)
  if (reason) throw new Error(reason)
  const legacy = 'radialSegments' in object.geometry && object.geometry.radialSegments !== undefined
  if (legacy && axis !== 'radial') throw new Error('Legacy radial-only primitives support the radial axis only.')
  const geometry = legacy ? { ...object.geometry, radialSegments: count }
    : { ...object.geometry, segments: { ...object.geometry.segments, [axis]: count } }
  assertPrimitiveSegments(geometry)
  const result = updatePrimitive(data, objectId, previous => ({ ...previous, geometry }))
  assertModelingSource(result.modeling!)
  return result
}
