import type { ModifierRecord } from '../../../modifiers/types'
import type { Model3DData } from '../../types'
import type { PrimitiveObject } from '../poly/primitiveSource'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { topologyFingerprint } from './contracts'
import { polyModifierRegistry } from './polyModifiers'
import { evaluateUvMap, readUvMapSettings } from './UvMapModifier'
import { polyModifierRecords, type PolyOutputAttributes } from './polyStackSource'

export type PolyStackEdit =
  | { kind: 'add'; type: 'editPoly' | 'select' | 'xform' | 'mirror' | 'subdivision' | 'optimize' | 'shell' | 'bevel' | 'array' | 'splineExtrude' | 'sweep' | 'lathe' | 'bend' | 'pathDeform' | 'skin' | 'uvwMap'; id: string }
  | { kind: 'update'; id: string; settings: Readonly<Record<string, unknown>> }
  | { kind: 'select'; id: string; vertexIds: readonly string[] }
  | { kind: 'toggle'; id: string; enabled: boolean }
  | { kind: 'move'; id: string; direction: -1 | 1 }
  | { kind: 'remove' | 'applyThrough'; id: string }
  | { kind: 'collapse' }

/** Prepare an atomic stack edit without touching scene/history. Legacy M48 is
 * adopted only on mutation. Evaluation rejects invalid reorder/bind/geometry
 * before publication. Apply Through bakes UV/slots and passes the prefix mask
 * to the suffix; Collapse drops the full recipe. Source IDs remain unchanged. */
export function editPolyModifierStack(data: Model3DData, objectId: string, edit: PolyStackEdit): Model3DData {
  const object = data.modeling?.objects.find(value => value.id === objectId)
  if (!object || object.frozen || object.visible === false) throw new Error('Select a visible editable native object.')
  const records = polyModifierRecords(object), modifiers = [...records]
  const index = 'id' in edit ? records.findIndex(record => record.id === edit.id) : -1
  let updated: PrimitiveObject = { ...object, editPoly: undefined, modifierStack: { ...object.modifierStack, version: 1, modifiers } }
  if (edit.kind === 'add') {
    const input = evaluatePolyObject(object)
    const record: ModifierRecord = edit.type === 'editPoly'
      ? { id: edit.id, type: edit.type, version: 1, enabled: true, settings: { source: { version: 1, id: edit.id, operations: [] } } }
      : polyModifierRegistry.newRecord(edit.type, edit.id, input)
    modifiers.push(record)
  } else if (edit.kind === 'collapse' || edit.kind === 'applyThrough') {
    if (edit.kind === 'applyThrough' && index < 0) throw new Error('Modifier no longer exists.')
    const count = edit.kind === 'collapse' ? records.length : index + 1
    if (!count) return data
    if (records.slice(0, count).some(record => record.enabled && record.type === 'subdivision' && record.settings.renderLevels !== undefined && record.settings.renderLevels !== record.settings.levels))
      throw new Error('Choose equal viewport/render Levels before baking Subdivision. This explicitly selects the baked resolution and preserves texture face ownership.')
    const result = evaluatePolyObject(object, count), remaining = records.slice(count)
    if (result.restUvw) throw new Error('XYZ to UVW needs a 2D texture bake before collapsing its modifier.')
    updated = { ...updated, editableMesh: meshSnapshotToEditableSource(result.mesh), uv: structuredClone(result.uv), faceSlots: { ...result.faceSlots },
      modifierStack: remaining.length ? { version: 1, modifiers: remaining, ...(result.mask !== null && { baseMask: result.mask }),
        outputs: Object.fromEntries(Object.entries(object.modifierStack?.outputs ?? {}).filter(([id]) => remaining.some(record => record.id === id))) } : undefined }
  } else {
    if (index < 0) throw new Error('Modifier no longer exists.')
    const before = modifiers[index]
    if (edit.kind === 'update') {
      modifiers[index] = { ...before, settings: { ...before.settings, ...structuredClone(edit.settings) } }
      const outputs = updated.modifierStack?.outputs
      const attributes = outputs?.[edit.id]
      if (before.type === 'uvwMap' && attributes?.uv) {
        // UV Layout writes to the last stage. Re-project its authored snapshot
        // so attached textures and unselected corners survive a gizmo edit.
        const settings = readUvMapSettings(modifiers[index].settings)
        if (settings.mapping.kind !== 'xyz') {
          const input = evaluatePolyObject(object, index)
          const uv = evaluateUvMap({ ...input, uv: attributes.uv }, settings).uv
          updated = { ...updated, modifierStack: { ...updated.modifierStack!, outputs: { ...outputs, [edit.id]: { ...attributes, uv } } } }
        }
      }
    }
    if (edit.kind === 'select') {
      if (before.type !== 'select') throw new Error('Choose a Select modifier.')
      modifiers[index] = { ...before, settings: { vertexIds: [...edit.vertexIds], inputFingerprint: topologyFingerprint(evaluatePolyObject(object, index).mesh) } }
    }
    if (edit.kind === 'toggle') modifiers[index] = { ...before, enabled: edit.enabled }
    if (edit.kind === 'remove') {
      modifiers.splice(index, 1)
      const outputs = { ...updated.modifierStack!.outputs }; delete outputs[edit.id]
      updated = { ...updated, modifierStack: { ...updated.modifierStack!, outputs } }
    }
    if (edit.kind === 'move') {
      const target = index + edit.direction
      if (![-1, 1].includes(edit.direction) || target < 0 || target >= modifiers.length) throw new Error('Modifier cannot move beyond the stack boundary.')
      ;[modifiers[index], modifiers[target]] = [modifiers[target], modifiers[index]]
    }
  }
  evaluatePolyObject(updated)
  evaluatePolyObject(updated, undefined, 'render')
  if (JSON.stringify(updated) === JSON.stringify(object)) return data
  return { ...data, version: data.version === 6 ? 6 : 5, modeling: { ...data.modeling!, version: 2, objects: data.modeling!.objects.map(value => value === object ? updated : value) } }
}

/** Attribute editors write to the last enabled output; a fully bypassed stack
 * edits its retained base. Overrides travel with a row through reorder/Undo. */
export function withPolyOutputAttributes(object: PrimitiveObject, attributes: PolyOutputAttributes): PrimitiveObject {
  const stack = object.modifierStack, last = stack && [...stack.modifiers].reverse().find(record => record.enabled)
  if (!stack || !last) return { ...object, ...(attributes.uv && { uv: attributes.uv }), ...(attributes.faceSlots && { faceSlots: { ...attributes.faceSlots } }) }
  return { ...object, modifierStack: { ...stack, outputs: { ...stack.outputs, [last.id]: { ...stack.outputs?.[last.id], ...attributes } } } }
}
