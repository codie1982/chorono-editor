import type { PrimitiveObject } from './primitiveSource'

/** The persisted parent is always a directly authored mesh in the same
 * scene. References borrow the parent's authored mesh inputs and surfaces,
 * while each occurrence retains its local identity, visibility and TRS. */
export function resolvePrimitiveReference(object: PrimitiveObject, objects: readonly PrimitiveObject[]): PrimitiveObject {
  if (object.referenceOf === undefined) return object
  const source = objects.find(candidate => candidate.id === object.referenceOf)
  if (!source || source.referenceOf !== undefined) throw new Error('The reference clone must point to an authored mesh in this scene.')
  const { id, name, visible, frozen, renderable, position, rotation, scale } = object
  return { ...source, id, name, visible, frozen, renderable, position, rotation, scale }
}

/** Prevent dangling references when removing scene objects together. */
export function primitiveReferenceRemovalReason(objects: readonly PrimitiveObject[], removedIds: ReadonlySet<string>): string | undefined {
  if (objects.some(object => object.referenceOf !== undefined && removedIds.has(object.referenceOf) && !removedIds.has(object.id))) {
    return 'Delete the mesh’s reference clones before deleting its source.'
  }
}
