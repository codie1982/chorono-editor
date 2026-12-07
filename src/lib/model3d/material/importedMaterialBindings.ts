import type { ModelContentInstance, ModelImportedMaterialSlot, ModelInventory, ModelMaterial } from '../content/types'
import { primitiveSurfaceDefaults } from './pbrSurface'

export const importedMaterialId = /^m\d+$/
export const authoredMaterialId = /^u_[a-z0-9_]{1,64}$/

/** Resolve the effective material identity of one direct glTF primitive slot. */
export function boundMaterialId(instance: ModelContentInstance | undefined, nodeId: string, slot: ModelImportedMaterialSlot): string {
  return instance?.materialBindings?.[nodeId]?.[slot.id] ?? slot.materialId
}

/** Resolve the original glTF shading template, if one belongs to this identity. */
export function importedMaterialSourceId(instance: ModelContentInstance | undefined, id: string): string | undefined {
  return importedMaterialId.test(id) ? id : instance?.materialAssets?.[id]?.sourceId
}

/** Resolve legacy overrides against the glTF baseline, including optional fields
 * added since the asset was first imported. Authored materials hold full factors. */
export function importedMaterialSurface(instance: ModelContentInstance | undefined, inventory: ModelInventory, id: string): ModelMaterial | undefined {
  const sourceId = importedMaterialSourceId(instance, id)
  const source = sourceId ? inventory.materials[sourceId] : undefined
  const override = instance?.materials[id]
  return source && override ? { ...source, ...override } : override ?? source
}

/** Resolve the ownership of a selected imported mesh or collection. An
 * editable mesh owns its direct slots. A grouping node owns its descendants. */
export function importedMaterialSlotOwners(inventory: ModelInventory, nodeId: string): readonly string[] {
  if (inventory.materialSlots?.[nodeId]?.length) return [nodeId]
  const nodes = new Map(inventory.nodes.map(node => [node.id, node]))
  return Object.keys(inventory.materialSlots ?? {}).filter(owner => {
    for (let current: string | null = owner, depth = 0; current && depth <= nodes.size; depth++) {
      if (current === nodeId) return true
      current = nodes.get(current)?.parentId ?? null
    }
    return false
  })
}

/** Return a detached instance with one updated slot binding. New and unique
 * also allocate the material in the same draft edit. The source slot is scoped
 * to the exact loaded revision. Images stay shared by revision-bound index. */
export function editImportedMaterialBinding(instance: ModelContentInstance, inventory: ModelInventory, nodeId: string, slotId: string,
  action: { kind: 'assign'; id: string } | { kind: 'new' | 'unique'; id: string; name: string }): ModelContentInstance {
  const slot = inventory.materialSlots?.[nodeId]?.find(entry => entry.id === slotId)
  if (instance.revision !== inventory.revision || !instance.nodes[nodeId] || !slot || !inventory.materials[slot.materialId])
    throw new Error('This material slot is unavailable in the loaded model revision.')
  const currentId = boundMaterialId(instance, nodeId, slot)
  const currentSurface = importedMaterialSurface(instance, inventory, currentId)
  if (!currentSurface) throw new Error('The material currently bound to this slot is missing.')
  let { materialAssets, materials } = instance
  if (action.kind === 'assign') {
    if (!importedMaterialSurface(instance, inventory, action.id)) throw new Error('The selected material is missing.')
    if (currentId === action.id) return instance
  } else {
    if (!authoredMaterialId.test(action.id) || materials[action.id]) throw new Error('This material ID is unavailable.')
    const sourceId = action.kind === 'unique' ? importedMaterialSourceId(instance, currentId) : undefined
    materialAssets = { ...materialAssets, [action.id]: { name: action.name, ...(sourceId ? { sourceId } : {}) } }
    materials = { ...materials, [action.id]: action.kind === 'unique' ? structuredClone(currentSurface)
      : { ...primitiveSurfaceDefaults, color: '#8aa9d6', map: -1, normalMap: -1, roughnessMap: -1, metalnessMap: -1 } }
  }
  const materialBindings = { ...instance.materialBindings }
  const slots = { ...materialBindings[nodeId] }
  if (action.id === slot.materialId) delete slots[slotId]
  else slots[slotId] = action.id
  if (Object.keys(slots).length) materialBindings[nodeId] = slots
  else delete materialBindings[nodeId]
  return { ...instance, materials, ...(materialAssets ? { materialAssets } : {}), materialBindings }
}
