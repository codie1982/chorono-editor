import type { ModelContentInstance, ModelInventory } from '@/lib/model3d/content/types'
import { boundMaterialId, importedMaterialSlotOwners, importedMaterialSurface } from '@/lib/model3d/material/importedMaterialBindings'
import { modelMaterialName } from './modelMaterialTarget'

/** Direct slots remain individually selectable even when they share a material.
 * Collection nodes expose their descendants' active materials as an overview. */
export function importedMaterialSlots(inventory: ModelInventory, instance: ModelContentInstance | undefined, nodeId: string) {
  const direct = inventory.materialSlots?.[nodeId]
  const byMaterial = new Set<string>()
  const slots = direct?.map(slot => ({ id: slot.id, materialId: boundMaterialId(instance, nodeId, slot) }))
    ?? (inventory.materialSlots
      ? importedMaterialSlotOwners(inventory, nodeId).flatMap(ownerId =>
        inventory.materialSlots![ownerId].map(slot => boundMaterialId(instance, ownerId, slot)))
      : inventory.nodes.find(node => node.id === nodeId)?.materialIds ?? []).flatMap(materialId => {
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
