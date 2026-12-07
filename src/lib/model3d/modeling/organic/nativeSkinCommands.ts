import type { ModifierRecord } from '../../../modifiers/types'
import type { Model3DData } from '../../types'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { updatePrimitive, type PrimitiveObject } from '../poly/primitiveSource'
import { polyModifierRecords } from '../stack/polyStackSource'
import { nativeSkinRecord } from './nativeRigState'
import { assertNativeSkinSource, type NativeSkinSource } from './nativeSkinSource'

/** Get the borrowed local-metre mesh at the active Skin input. With no Skin,
 * the evaluated output is the binding domain for the next row. */
export function nativeSkinInputMesh(object: PrimitiveObject) {
  const records = polyModifierRecords(object)
  const row = nativeSkinRecord(object) ?? records.findLast(record => record.type === 'skin')
  return evaluatePolyObject(object, row ? records.indexOf(row) : undefined).mesh
}

/** Overlay temporary joint poses on the current viewport frame. The caller
 * has validated the original Skin and only changes finite pose coordinates.
 * Keep authored bindings, stack outputs and structural validation untouched. */
export function previewNativeSkinTransforms(data: Model3DData, objectId: string, source: NativeSkinSource): Model3DData {
  return updatePrimitive(data, objectId, object => {
    const row = nativeSkinRecord(object)
    const stack = object.modifierStack
    if (!row || !stack) return object
    return { ...object, modifierStack: { ...stack, modifiers: stack.modifiers.map(modifier =>
      modifier === row ? { ...row, settings: { ...row.settings, source } } : modifier) } }
  })
}

/** Write or remove the last active Skin without replacing adjacent modifiers.
 * Evaluates both quality profiles before returning, including dependent rows
 * that must still match their bind or selection domain. */
export function withNativeSkin(data: Model3DData, objectId: string, source: NativeSkinSource | null): Model3DData {
  return updatePrimitive(data, objectId, object => {
    if (object.frozen || object.visible === false) throw new Error('Show and unfreeze the 3D object before editing its Skin.')
    const modifiers = [...polyModifierRecords(object)]
    const row = nativeSkinRecord(object) ?? modifiers.findLast(record => record.type === 'skin')
    if (!source && !row) return object
    const { outputs: previousOutputs, ...stack } = object.modifierStack ?? {}
    const outputs = { ...previousOutputs }
    if (source) {
      assertNativeSkinSource(source)
      let id = row?.id ?? 'skin_native'
      if (!row) for (let suffix = 2; modifiers.some(record => record.id === id); suffix++) id = `skin_native_${suffix}`
      const next: ModifierRecord = { id, version: 1, type: 'skin', enabled: true, settings: { source } }
      if (row) modifiers[modifiers.indexOf(row)] = next
      else modifiers.push(next)
    } else if (row) {
      modifiers.splice(modifiers.indexOf(row), 1)
      delete outputs[row.id]
    }
    const updated: PrimitiveObject = {
      ...object, editPoly: undefined,
      modifierStack: modifiers.length ? { ...stack, version: 1, modifiers, ...(Object.keys(outputs).length && { outputs }) } : undefined,
    }
    evaluatePolyObject(updated)
    evaluatePolyObject(updated, undefined, 'render')
    return updated
  })
}
