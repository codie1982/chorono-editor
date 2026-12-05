import { canonicalJson } from '../../hash/CanonicalRecordHash'
import type { ModelContentInstance, ModelInventory } from '../content/types'
import type { ModelSelection } from '../inspection/types'
import { editPrimitiveMaterial, primitiveMaterialAssetId, primitiveSlotSurface } from '../modeling/poly/primitiveMaterialSlots'
import { resolvePrimitiveReference } from '../modeling/poly/primitiveReference'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import type { Model3DData } from '../types'
import { authoredMaterialId, boundMaterialId, editImportedMaterialBinding, importedMaterialSlotOwners, importedMaterialSourceId, importedMaterialSurface } from './importedMaterialBindings'
import { MODEL_TEXTURE_INPUTS } from './materialTextureInputs'
import { primitiveSurfaceDefaults } from './pbrSurface'

export type OpenModelMaterial = { kind: 'native'; id: string } | { kind: 'surface'; objectId: string }
  | { kind: 'imported'; instanceId: string; id: string }
export type ModelMaterialInventory = (instanceId: string) => ModelInventory | undefined

export interface ModelMaterialUser {
  selection: ModelSelection
  name: string
  slots: readonly string[]
  firstSlotId: string
  frozen: boolean
  instanceFrozen?: boolean
  copy?: boolean
}

export interface ModelMaterialSlotAddress extends ModelSelection { slotId: string }

/** Resolve selected models to distinct slots, using the explicitly active
 * slot on the primary mesh and the first editable slot on other meshes.
 * Imported grouping rows address descendants rather than empty group nodes. */
export function selectedModelMaterialSlots(data: Model3DData, selection: readonly ModelSelection[],
  active: ModelMaterialSlotAddress | undefined, inventoryFor: ModelMaterialInventory): ModelMaterialSlotAddress[] {
  const slots = new Map<string, ModelMaterialSlotAddress>()
  for (const target of selection) {
    const { instanceId, nodeId } = target
    if (instanceId === PRIMITIVE_SELECTION_INSTANCE) {
      if (!data.modeling?.objects.some(object => object.id === nodeId)) continue
      const slotId = active?.instanceId === instanceId && active.nodeId === nodeId ? active.slotId : 'base'
      slots.set(`${instanceId}:${nodeId}`, { ...target, slotId })
      continue
    }
    const instance = data.content?.instances[instanceId]
    const inventory = inventoryFor(instanceId)
    if (!instance || !inventory || instance.revision !== inventory.revision) continue
    for (const owner of importedMaterialSlotOwners(inventory, nodeId)) {
      const editable = inventory.materialSlots?.[owner]?.filter(slot => inventory.materials[slot.materialId])
      const preferred = active?.instanceId === instanceId && active.nodeId === owner ? active.slotId : undefined
      const slot = editable?.find(slot => slot.id === preferred) ?? editable?.[0]
      if (slot) slots.set(`${instanceId}:${owner}`, { instanceId, nodeId: owner, slotId: slot.id })
    }
  }
  return Array.from(slots.values())
}

/** Stable editor identity. Imported indices are local to their owning model instance. */
export function openModelMaterialKey(material: OpenModelMaterial): string {
  if (material.kind === 'native') return `material:${material.id}`
  if (material.kind === 'surface') return `surface:${material.objectId}`
  return `imported:${material.instanceId}:${material.id}`
}

/** Add an editable catalog entry without creating or touching any assignment. */
export function newUnassignedModelMaterial(data: Model3DData, material: Exclude<OpenModelMaterial, { kind: 'surface' }>, name: string): Model3DData {
  const surface = { ...primitiveSurfaceDefaults, color: '#8aa9d6' }
  if (material.kind === 'native') return addNativeMaterial(data, material.id, name, surface)
  const instance = data.content?.instances[material.instanceId]
  if (!instance || !authoredMaterialId.test(material.id) || instance.materials[material.id]) throw new Error('This model material ID is unavailable.')
  if (Object.keys(instance.materials).length >= 2048) throw new Error('This model has reached its material limit.')
  return replaceInstance(data, material.instanceId, { ...instance,
    materialAssets: { ...instance.materialAssets, [material.id]: { name } },
    materials: { ...instance.materials, [material.id]: { ...surface, map: -1, normalMap: -1, roughnessMap: -1, metalnessMap: -1 } },
  })
}

/** Assign all supplied slots in one detached source result. A local legacy
 * surface is promoted to a shared scene material on its first explicit
 * assignment. A failure returns no partial scene or slot changes. */
export function assignOpenModelMaterial(data: Model3DData, material: OpenModelMaterial, slots: readonly ModelMaterialSlotAddress[],
  inventoryFor: ModelMaterialInventory, newToken: () => string): { data: Model3DData; material: OpenModelMaterial } {
  const reason = modelMaterialAssignmentReason(data, material, slots, inventoryFor)
  if (reason) throw new Error(reason)
  let next = data
  let assigned = material
  if (material.kind === 'surface') {
    const owner = data.modeling?.objects.find(object => object.id === material.objectId)
    if (!owner) throw new Error('The object surface is unavailable.')
    const id = `pbr_${newToken()}`
    next = addNativeMaterial(data, id, `${owner.name} Surface`, primitiveSlotSurface(data.modeling, owner, 'base'))
    assigned = { kind: 'native', id }
  }
  if (assigned.kind === 'surface') throw new Error('The object surface is unavailable.')
  const copiesByOwner = new Map<string, string>()
  const owner = modelMaterialScope(assigned)
  for (const { instanceId, nodeId, slotId } of slots) {
    let id = instanceId === owner ? assigned.id : copiesByOwner.get(instanceId)
    if (!id) {
      const copy = copyMaterial(next, assigned, instanceId, newToken, inventoryFor)
      id = copy.id
      next = copy.data
      copiesByOwner.set(instanceId, id)
    }
    if (instanceId === PRIMITIVE_SELECTION_INSTANCE) {
      const object = next.modeling?.objects.find(item => item.id === nodeId)
      if (object?.materialSlots?.[slotId] !== id) next = editPrimitiveMaterial(next, nodeId, { slotId }, { kind: 'assign', id }).data
    } else {
      const inventory = inventoryFor(instanceId)
      const instance = next.content?.instances[instanceId]
      if (!inventory || !instance) throw new Error('Prepare this model before assigning its materials.')
      const edited = editImportedMaterialBinding(instance, inventory, nodeId, slotId, { kind: 'assign', id })
      if (edited !== instance) next = replaceInstance(next, instanceId, edited)
    }
  }
  return { material: assigned, data: next }
}

/** Material scope is the native scene catalog or the exact imported instance. */
export function modelMaterialScope(material: OpenModelMaterial): string {
  return material.kind === 'imported' ? material.instanceId : PRIMITIVE_SELECTION_INSTANCE
}

/** Before updating any slots, verify locks and protect glTF template and
 * embedded-resource references when a material crosses source revision. */
export function modelMaterialAssignmentReason(data: Model3DData, material: OpenModelMaterial,
  slots: readonly ModelMaterialSlotAddress[], inventoryFor: ModelMaterialInventory): string | undefined {
  if (!slots.length) return 'Select a model with an editable material slot.'
  const source = material.kind === 'imported' ? data.content?.instances[material.instanceId] : undefined
  const sourceInventory = material.kind === 'imported' ? inventoryFor(material.instanceId) : undefined
  const surface = material.kind === 'imported' && source && sourceInventory && importedMaterialSurface(source, sourceInventory, material.id)
  const embedded = material.kind === 'imported' && surface && (importedMaterialSourceId(source, material.id) !== undefined
    || MODEL_TEXTURE_INPUTS.some(([port]) => (surface[port] ?? -1) >= 0)
    || surface.graph?.nodes.some(node => node.kind === 'bitmap' && node.image >= 0))
  for (const slot of slots) {
    if (slot.instanceId !== PRIMITIVE_SELECTION_INSTANCE) {
      const instance = data.content?.instances[slot.instanceId]
      if (instance?.frozen || instance?.nodes[slot.nodeId]?.frozen) return 'Unfreeze the selected models before assigning a material.'
      if (embedded && (instance?.assetId !== source?.assetId || instance?.revision !== source?.revision))
        return 'This material uses an imported template or embedded image from a different model revision.'
      continue
    }
    if (embedded) return 'This material uses an imported template or embedded image unavailable on native models.'
    const object = data.modeling?.objects.find(item => item.id === slot.nodeId)
    if (object?.frozen) return 'Unfreeze the selected models before assigning a material.'
    if (object?.referenceOf) return 'Assign the material to the source of the reference clone.'
  }
}

/** Find every direct slot that resolves the open identity, including inherited
 * native clone occurrences. Multiple slots on one object share one row. */
export function modelMaterialUsers(data: Model3DData, material: OpenModelMaterial, inventoryFor: ModelMaterialInventory): ModelMaterialUser[] {
  const key = openModelMaterialKey(material)
  const imports = Object.entries(data.content?.instances ?? {}).flatMap(([instanceId, instance]) => {
    const copies = new Set(Object.entries(instance.materialAssets ?? {}).flatMap(([id, asset]) => asset.copiedFrom === key ? [id] : []))
    const originalId = material.kind === 'imported' && instanceId === material.instanceId ? material.id : undefined
    if (!copies.size && originalId === undefined) return []
    const inventory = inventoryFor(instanceId)
    if (!instance || !inventory || inventory.revision !== instance.revision) return []
    return inventory.nodes.flatMap(node => {
      const pose = instance.nodes[node.id]
      const slots = inventory.materialSlots?.[node.id]?.flatMap((slot, index) => {
        const id = boundMaterialId(instance, node.id, slot)
        const copy = copies.has(id)
        return copy || id === originalId ? [{ name: `Slot ${index + 1}`, id: slot.id, copy }] : []
      })
      return pose && slots?.length ? [{ selection: { instanceId, nodeId: node.id },
        name: pose.name ?? node.name, slots: slots.map(slot => slot.name), firstSlotId: slots[0].id, copy: slots.some(slot => slot.copy),
        frozen: pose.frozen === true, instanceFrozen: instance.frozen }] : []
    })
  })
  const objects = data.modeling?.objects ?? []
  const native = objects.flatMap(object => {
    const source = resolvePrimitiveReference(object, objects)
    let copy = false
    const slots = material.kind === 'surface'
      ? (object.referenceOf ?? object.id) === material.objectId && !source.materialSlots?.base ? ['base'] : []
      : Object.entries(source.materialSlots ?? {}).flatMap(([slot, id]) => {
        const isCopy = data.modeling?.materials?.[id]?.copiedFrom === key
        if (!isCopy && (material.kind !== 'native' || id !== material.id)) return []
        copy ||= isCopy
        return [slot]
      })
    return slots.length ? [{ selection: { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.id },
      name: object.name, slots: slots.map(slot => slot === 'base' ? 'Base' : slot.replace(/^slot_(\d+)$/, 'Slot $1')),
      firstSlotId: slots[0], copy, frozen: object.frozen === true }] : []
  })
  return [...native, ...imports]
}

/** Keep a portable copy in a different owner while preserving same-asset
 * imported templates and indexed textures when that exact revision is loaded.
 * An already identical copy can be reused across additional selected slots. */
function copyMaterial(data: Model3DData, material: Exclude<OpenModelMaterial, { kind: 'surface' }>, target: string,
  newToken: () => string, inventoryFor: ModelMaterialInventory): { data: Model3DData; id: string } {
  const copiedFrom = openModelMaterialKey(material)
  const owner = material.kind === 'imported' ? data.content?.instances[material.instanceId] : undefined
  const inventory = material.kind === 'imported' ? inventoryFor(material.instanceId) : undefined
  const native = material.kind === 'native' ? data.modeling?.materials?.[material.id] : undefined
  const imported = material.kind === 'imported' && inventory ? importedMaterialSurface(owner, inventory, material.id) : undefined
  const name = native?.name ?? owner?.materialAssets?.[material.id]?.name ?? inventory?.materialNames?.[material.id] ?? `Material ${material.id}`
  if (!native && !imported) throw new Error('The open material is unavailable.')
  if (target === PRIMITIVE_SELECTION_INSTANCE) {
    const { map, normalMap, roughnessMap, metalnessMap, emissiveMap, aoMap, ...surface } = imported!
    const key = canonicalJson(surface)
    const existing = Object.entries(data.modeling?.materials ?? {}).find(([, asset]) => asset.copiedFrom === copiedFrom && canonicalJson(asset.surface) === key)
    if (existing) return { data, id: existing[0] }
    const id = `pbr_${newToken()}`
    return { data: addNativeMaterial(data, id, name, surface, copiedFrom), id }
  }
  const destination = data.content?.instances[target]
  if (!destination) throw new Error('Prepare this model before assigning its materials.')
  const sourceId = imported && owner?.assetId === destination.assetId && owner.revision === destination.revision
    ? importedMaterialSourceId(owner, material.id) : undefined
  const surface = { map: -1, normalMap: -1, roughnessMap: -1, metalnessMap: -1, ...(native?.surface ?? imported!) }
  const key = canonicalJson(surface)
  const existing = Object.entries(destination.materialAssets ?? {}).find(([id, asset]) => asset.copiedFrom === copiedFrom
    && asset.sourceId === sourceId && destination.materials[id] && canonicalJson(destination.materials[id]) === key)
  if (existing) return { data, id: existing[0] }
  const id = `u_${newToken()}`
  const created = newUnassignedModelMaterial(data, { kind: 'imported', instanceId: target, id }, name)
  const instance = created.content!.instances[target]
  return { data: replaceInstance(created, target, { ...instance,
    materialAssets: { ...instance.materialAssets, [id]: { name, copiedFrom, ...(sourceId ? { sourceId } : {}) } },
    materials: { ...instance.materials, [id]: surface },
  }), id }
}

/** Provide the scene-owned catalog entry, preserving the native object table. */
function addNativeMaterial(data: Model3DData, id: string, name: string, surface: ReturnType<typeof primitiveSlotSurface>, copiedFrom?: string): Model3DData {
  const modeling = data.modeling ?? { version: 1, objects: [] }
  if (!primitiveMaterialAssetId.test(id) || modeling.materials?.[id]) throw new Error('This scene material ID is unavailable.')
  if (Object.keys(modeling.materials ?? {}).length >= 64) throw new Error('This scene has reached its material limit.')
  return { ...data, version: data.version < 4 ? 4 : data.version, modeling: { ...modeling,
    materials: { ...modeling.materials, [id]: { name, surface, ...(copiedFrom ? { copiedFrom } : {}) } } } }
}

/** Replace exactly one loaded instance in the detached scene source. */
function replaceInstance(data: Model3DData, id: string, instance: ModelContentInstance): Model3DData {
  return { ...data, content: { ...data.content!, instances: { ...data.content!.instances, [id]: instance } } }
}
