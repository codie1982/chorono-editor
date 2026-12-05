'use client'

import { useState } from 'react'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import { assignOpenModelMaterial, modelMaterialAssignmentReason, modelMaterialScope, modelMaterialUsers, newUnassignedModelMaterial,
  openModelMaterialKey, selectedModelMaterialSlots, type ModelMaterialInventory, type ModelMaterialSlotAddress, type OpenModelMaterial } from '@/lib/model3d/material/modelMaterialAssignment'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { Model3DData } from '@/lib/model3d/types'
import { modelMaterialName, modelMaterialTarget } from './modelMaterialTarget'

/** Resolve the opened material independently of scene selection. Explicitly
 * opened materials stay active until the user follows the selected slot again.
 * Unassigned assets and assignment batches use validated draft commands. */
export function useMaterialWorkspaceAssignment({ active, data, context, selections, slot, inventoryFor, blocked, commit }: {
  active: boolean; data: Model3DData; context?: OpenModelMaterial; selections: readonly ModelSelection[]; slot?: ModelMaterialSlotAddress
  inventoryFor: ModelMaterialInventory; blocked: boolean
  commit(label: string, edit: (current: Model3DData) => Model3DData): boolean
}) {
  const [opened, setOpened] = useState<OpenModelMaterial>()
  const explicitTarget = active && modelMaterialTarget(data, opened, inventoryFor)
  const material = active ? explicitTarget && opened ? opened : context : undefined
  const target = material ? explicitTarget || modelMaterialTarget(data, material, inventoryFor) : undefined
  const followSlot = !material || !!context && openModelMaterialKey(context) === openModelMaterialKey(material)
  const scope = context?.kind === 'imported' ? context.instanceId : material?.kind === 'imported' && !selections.length ? material.instanceId : undefined
  const native = active ? Object.entries(data.modeling?.materials ?? {}).map(([id, asset]) => ({
    material: { kind: 'native' as const, id }, name: asset.name,
  })) : []
  const importedChoices = active ? Array.from(new Set([scope, material?.kind === 'imported' ? material.instanceId : undefined])).flatMap(instanceId => {
    const instance = instanceId ? data.content?.instances[instanceId] : undefined
    const inventory = instanceId ? inventoryFor(instanceId) : undefined
    if (!instanceId || !instance || !inventory || instance.revision !== inventory.revision) return []
    return [...Object.keys(inventory.materials), ...Object.keys(instance.materialAssets ?? {})].map(id => ({
      material: { kind: 'imported' as const, instanceId, id }, name: `${instance.name} · ${modelMaterialName(inventory, id, instance)}`,
    }))
  }) : []
  const catalog = [...native, ...importedChoices, ...(material?.kind === 'surface' && target ? [{ material, name: `${target.title} Surface` }] : [])]
  const selectedSlots = active ? selectedModelMaterialSlots(data, selections, slot, inventoryFor) : []
  const reason = !material ? 'Open or create a material.' : modelMaterialAssignmentReason(data, material, selectedSlots, inventoryFor)
  const users = material ? modelMaterialUsers(data, material, inventoryFor) : []
  const copies = !!material && selectedSlots.some(slot => slot.instanceId !== modelMaterialScope(material))
  const token = () => crypto.randomUUID().replaceAll('-', '')

  return {
    material, target, followSlot, users, copies, count: selectedSlots.length, reason,
    choices: catalog.map(({ material, name }) => ({ id: openModelMaterialKey(material), name })),
    openedKey: opened && explicitTarget ? openModelMaterialKey(opened) : '',
    open(key: string) { setOpened(catalog.find(({ material }) => openModelMaterialKey(material) === key)?.material) },
    pin() { if (material) setOpened(material) },
    follow() { setOpened(undefined) },
    /** Create a named catalog entry while retaining the selected objects and their slots. */
    create() {
      if (blocked) return
      const newMaterial: Exclude<OpenModelMaterial, { kind: 'surface' }> = scope
        ? { kind: 'imported', instanceId: scope, id: `u_${token()}` } : { kind: 'native', id: `pbr_${token()}` }
      if (commit('New material', current => {
        const count = scope ? Object.keys(current.content?.instances[scope]?.materialAssets ?? {}).length
          : Object.keys(current.modeling?.materials ?? {}).length
        return newUnassignedModelMaterial(current, newMaterial, count ? `New Material ${count + 1}` : 'New Material')
      })) setOpened(newMaterial)
    },
    /** Assign every compatible selected target as one history operation. */
    assign() {
      if (!material || reason || blocked) return
      let nextMaterial = material
      if (commit('Assign material', current => {
        const result = assignOpenModelMaterial(current, material,
          selectedModelMaterialSlots(current, selections, slot, inventoryFor), inventoryFor, token)
        nextMaterial = result.material
        return result.data
      })) setOpened(nextMaterial)
    },
  }
}
