import type { ModelContentInstance, ModelInventory } from '@/lib/model3d/content/types'
import { boundMaterialId, importedMaterialSurface } from '@/lib/model3d/material/importedMaterialBindings'
import { modelMaterialName } from './modelMaterialTarget'

/** Direct slots remain individually selectable even when they share a material.
 * Collection nodes expose their descendants' active materials as an overview. */
export function importedMaterialSlots(inventory: ModelInventory, instance: ModelContentInstance | undefined, nodeId: string) {
  const direct = inventory.materialSlots?.[nodeId]
  const byMaterial = new Set<string>()
  const nodes = new Map(inventory.nodes.map(node => [node.id, node]))
  const belongsTo = (ownerId: string) => {
    for (let current: string | null = ownerId, depth = 0; current && depth <= nodes.size; depth++) {
      if (current === nodeId) return true
      current = nodes.get(current)?.parentId ?? null
    }
    return false
  }
  const slots = direct?.map(slot => ({ id: slot.id, materialId: boundMaterialId(instance, nodeId, slot) }))
    ?? (inventory.materialSlots
      ? Object.entries(inventory.materialSlots).flatMap(([ownerId, entries]) => belongsTo(ownerId)
        ? entries.map(slot => boundMaterialId(instance, ownerId, slot)) : [])
      : nodes.get(nodeId)?.materialIds ?? []).flatMap(materialId => {
      if (byMaterial.has(materialId)) return []
      byMaterial.add(materialId)
      return [{ id: materialId, materialId }]
    })
  const editable = slots.flatMap(slot => {
    const surface = importedMaterialSurface(instance, inventory, slot.materialId)
    return surface ? [{ ...slot, name: modelMaterialName(inventory, slot.materialId, instance), color: surface.color }] : []
  })
  return editable.map((slot, i) => editable.some(other => other.id !== slot.id && other.name === slot.name)
    ? { ...slot, name: `${slot.name} · Slot ${i + 1}` } : slot)
}

/** Derive unique direct owners from current bindings, including a slot to pick
 * when navigating to another user of the same effective material. */
export function importedMaterialUsers(inventory: ModelInventory, instance: ModelContentInstance, materialId: string) {
  return inventory.nodes.flatMap(node => {
    const slot = inventory.materialSlots?.[node.id]?.find(entry => boundMaterialId(instance, node.id, entry) === materialId)
    return slot && instance.nodes[node.id] ? [{ id: node.id, slotId: slot.id, name: instance.nodes[node.id].name ?? node.name }] : []
  })
}
