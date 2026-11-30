import type { Model3DData } from '../../types'
import type { PrimitiveObject } from './primitiveSource'
import { evaluatePolyObject } from './evaluatePolyObject'
import type { EditPolyOperation, PolyEditRequest } from './editPolySource'
import { topologyFingerprint } from '../stack/contracts'
import { applyPolyEdit } from './applyPolyEdit'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import { withPolyOutputAttributes } from '../stack/polyStackActions'

/** Prepare a one-face Extrude against the retained, unsampled object. An exact
 * expected object reference prevents stale UI commits, including position edits.
 * A zero-distance result returns the original data and creates no M48/Undo row.
 * First successful operation promotes v5/modeling v2 while preserving the base. */
export function appendFaceExtrude(data: Model3DData, objectId: string, faceId: string, distance: number,
  operationId: string, expectedObject?: PrimitiveObject): Model3DData {
  return appendPolyEdit(data, objectId, { kind: 'extrude-face', mode: 'polygon', selectionIds: [faceId], parameters: { distance } }, operationId, expectedObject)
}

/** Append one validated native operation to the enabled tail Edit Poly or an
 * atomically created new stage, adopting legacy recipes on the existing path.
 * Retains base/IDs/overrides, exact expected-object CAS and identity no-Undo.
 * New version1 tool discriminants do not change old Extrude replay semantics. */
export function appendPolyEdit(data: Model3DData, objectId: string, request: PolyEditRequest, operationId: string, expectedObject?: PrimitiveObject): Model3DData {
  const object = data.modeling?.objects.find(item => item.id === objectId)
  if (!object || object.frozen || object.visible === false) throw new Error('Select a visible, editable native mesh.')
  if (expectedObject && object !== expectedObject) throw new Error('The Edit Poly source changed. Restart the preview.')
  const input = evaluatePolyObject(object)
  if (applyPolyEdit(input, request, operationId) === input) return data
  const operation: EditPolyOperation = { ...request, id: operationId, toolVersion: 1, inputFingerprint: topologyFingerprint(input.mesh) }
  let updated: PrimitiveObject
  if (object.modifierStack) {
    const modifiers = [...object.modifierStack.modifiers], last = modifiers.at(-1)
    const source = last?.enabled && last.type === 'editPoly' ? last.settings.source as import('./editPolySource').EditPolySource : undefined
    const editPoly = { version: 1 as const, id: source?.id ?? `edit_${operationId}`, operations: appendEditOperation(source?.operations ?? [], operation) }
    const record = { id: source ? last!.id : editPoly.id, type: 'editPoly', version: 1 as const, enabled: true, settings: { source: editPoly } }
    source ? modifiers.splice(modifiers.length - 1, 1, record) : modifiers.push(record)
    updated = { ...object, modifierStack: { ...object.modifierStack, modifiers } }
  } else {
    const editPoly = { version: 1 as const, id: object.editPoly?.id ?? `edit_${operationId}`, operations: appendEditOperation(object.editPoly?.operations ?? [], operation) }
    updated = { ...object, editPoly }
  }
  evaluatePolyObject(updated)
  return { ...data, version: data.version === 6 ? 6 : 5, modeling: { ...data.modeling!, version: 2, objects: data.modeling!.objects.map(item => item === object ? updated : item) } }
}

/** Consecutive moves share one sparse translation record. Keep the original
 * stage ID and UV/material overrides so repeated drags do not fill the stack. */
function appendEditOperation(previous: readonly EditPolyOperation[], operation: EditPolyOperation): readonly EditPolyOperation[] {
  const tail = previous.at(-1)
  if (tail?.kind !== 'move-vertices' || operation.kind !== 'move-vertices') return [...previous, operation]
  const offsets = new Map(tail.selectionIds.map((id, index) => [id, tail.parameters.offsets[index]]))
  operation.selectionIds.forEach((id, index) => {
    const before = offsets.get(id)
    const delta = operation.parameters.offsets[index]
    offsets.set(id, before ? { x: before.x + delta.x, y: before.y + delta.y, z: before.z + delta.z } : delta)
  })
  return [...previous.slice(0, -1), { ...tail, selectionIds: Array.from(offsets.keys()), parameters: { offsets: Array.from(offsets.values()) } }]
}

/** Write evaluated UVs to the latest stage, preserving the retained base.
 * The caller validates ownership against that stage's evaluated mesh. */
export function withPolyUv(object: PrimitiveObject, uv: PrimitiveUvSource): PrimitiveObject {
  if (object.modifierStack) return withPolyOutputAttributes(object, { uv })
  if (!object.editPoly) return { ...object, uv }
  const operations = object.editPoly.operations.map((operation, i, all) => i === all.length - 1 ? { ...operation, uvOverride: uv } : operation)
  return { ...object, editPoly: { ...object.editPoly, operations } }
}

/** Material face edits affect the final logical stage, including generated
 * side faces. Scene-owned material assets and slot bindings stay on the object. */
export function withPolyFaceSlots(object: PrimitiveObject, faceSlots: Record<string, string>): PrimitiveObject {
  if (object.modifierStack) return withPolyOutputAttributes(object, { faceSlots })
  if (!object.editPoly) return { ...object, faceSlots }
  const operations = object.editPoly.operations.map((operation, i, all) => i === all.length - 1 ? { ...operation, faceSlotsOverride: faceSlots } : operation)
  return { ...object, editPoly: { ...object.editPoly, operations } }
}
