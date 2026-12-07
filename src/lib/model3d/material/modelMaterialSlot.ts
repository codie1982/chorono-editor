import type { ModelSelection } from '../inspection/types'
import { editPrimitiveMaterial } from '../modeling/poly/primitiveMaterialSlots'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import type { Model3DData } from '../types'
import { boundMaterialId, editImportedMaterialBinding } from './importedMaterialBindings'
import { modelMaterialAssignmentReason, selectedModelMaterialSlots, type ModelMaterialInventory,
  type ModelMaterialSlotAddress, type OpenModelMaterial } from './modelMaterialAssignment'

/** Inspect a concrete, revision-bound material slot. A grouping node may
 * address one mesh, but a group with multiple mesh owners stays ambiguous. */
export function resolveModelMaterialSlot(data: Model3DData, target: ModelSelection, preferred: string | undefined,
  inventoryFor: ModelMaterialInventory) {
  const slots = selectedModelMaterialSlots(data, [target], preferred ? { ...target, slotId: preferred } : undefined, inventoryFor)
  if (slots.length !== 1) return
  const address = slots[0]
  const { instanceId, nodeId, slotId } = address
  let material: OpenModelMaterial
  let name: string
  let implicit: boolean
  if (instanceId === PRIMITIVE_SELECTION_INSTANCE) {
    const object = data.modeling?.objects.find(item => item.id === nodeId)
    if (!object) return
    const materialId = object.materialSlots?.[slotId]
    if (!materialId && slotId !== 'base') return
    material = materialId ? { kind: 'native', id: materialId } : { kind: 'surface', objectId: nodeId }
    name = object.name
    implicit = !materialId
  } else {
    const instance = data.content?.instances[instanceId]
    const inventory = inventoryFor(instanceId)
    const slot = inventory?.materialSlots?.[nodeId]?.find(item => item.id === slotId)
    if (!instance || !inventory || !slot || instance.revision !== inventory.revision) return
    const id = boundMaterialId(instance, nodeId, slot)
    material = { kind: 'imported', instanceId, id }
    name = instance.nodes[nodeId]?.name ?? inventory.nodes.find(node => node.id === nodeId)?.name ?? instance.name
    implicit = id === inventory.implicitMaterialId
  }
  const reason = modelMaterialAssignmentReason(data, material, [address], inventoryFor)
  return { address, material, name, implicit, reason }
}

/** Create a unique catalog asset from the effective implicit PBR surface.
 * Bind it to the exact supplied slot in the same detached source result.
 * Previously assigned materials, topology, UV data and other slots stay intact. */
export function ensureExplicitModelMaterial(data: Model3DData, address: ModelMaterialSlotAddress, inventoryFor: ModelMaterialInventory,
  newToken = () => crypto.randomUUID().replaceAll('-', '')): Model3DData {
  const slot = resolveModelMaterialSlot(data, address, address.slotId, inventoryFor)
  if (!slot || slot.address.nodeId !== address.nodeId || slot.address.slotId !== address.slotId) throw new Error('The selected material slot is unavailable.')
  if (!slot.implicit) return data
  if (slot.reason) throw new Error(slot.reason)
  const name = `${slot.name.slice(0, 112)} Surface`
  const { instanceId, nodeId, slotId } = address
  if (instanceId === PRIMITIVE_SELECTION_INSTANCE) {
    return editPrimitiveMaterial(data, nodeId, { slotId }, { kind: 'unique', id: `pbr_${newToken()}`, name }).data
  }
  const instance = data.content!.instances[instanceId]
  const edited = editImportedMaterialBinding(instance, inventoryFor(instanceId)!, nodeId, slotId,
    { kind: 'unique', id: `u_${newToken()}`, name })
  return { ...data, content: { ...data.content!, instances: { ...data.content!.instances, [instanceId]: edited } } }
}
