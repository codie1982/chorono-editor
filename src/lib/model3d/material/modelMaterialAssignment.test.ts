import { expect, it } from 'vitest'
import { assertInstanceInventory } from '../content/assertInstanceInventory'
import { withModelContent } from '../content/modelContent'
import type { ModelInventory, ModelNodeInfo } from '../content/types'
import { addPrimitive, PRIMITIVE_SELECTION_INSTANCE as NATIVE } from '../modeling/poly/primitiveSource'
import { modelDefaults, validateModel } from '../source/modelDefaults'
import type { Model3DData } from '../types'
import { primitiveSlotSurface } from '../modeling/poly/primitiveMaterialSlots'
import { ensureExplicitModelMaterial, resolveModelMaterialSlot } from './modelMaterialSlot'
import { assignOpenModelMaterial, modelMaterialAssignmentReason, modelMaterialUsers, newUnassignedModelMaterial, selectedModelMaterialSlots } from './modelMaterialAssignment'

const node = (id: string, parentId: string | null): ModelNodeInfo => ({
  id, parentId, name: id, kind: parentId ? 'Mesh' : 'Group', materialIds: parentId ? ['m0'] : [],
  position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, visible: true,
})
const inventory: ModelInventory = {
  revision: 'a'.repeat(64), nodes: [node('n0', null), node('n1', 'n0'), node('n2', 'n0')], clips: [],
  materials: { m0: { color: '#884422', roughness: .4, metalness: 0, opacity: 1, map: -1, normalMap: -1, roughnessMap: -1, metalnessMap: -1 } },
  textures: [], textureColorSpaces: [],
  materialSlots: { n1: [{ id: 'p0', materialId: 'm0' }, { id: 'p1', materialId: 'm0' }], n2: [{ id: 'p0', materialId: 'm0' }] },
}

const native = (nodeId: string) => ({ instanceId: NATIVE, nodeId })
const imported = (nodeId: string) => ({ instanceId: 'primary', nodeId })
const inventoryFor = () => inventory
const authored = { kind: 'native', id: 'pbr_material' } as const
const importedAuthored = { kind: 'imported', instanceId: 'primary', id: 'u_material' } as const

it('promotes the selected default surface to a unique asset while retaining the original appearance', () => {
  const base = addPrimitive(addPrimitive(modelDefaults('assembly'), inventory, 'box', 'box'), inventory, 'sphere', 'sphere')
  const slot = resolveModelMaterialSlot(base, native('box'), undefined, inventoryFor)!
  expect(slot.implicit).toBe(true)
  const original = base.modeling!.objects[0]
  const next = ensureExplicitModelMaterial(base, slot.address, inventoryFor, () => 'boxsurface')
  expect(next.modeling!.objects[0].materialSlots?.base).toBe('pbr_boxsurface')
  expect(next.modeling!.materials?.pbr_boxsurface.surface).toEqual(primitiveSlotSurface(base.modeling, original, 'base'))
  expect(next.modeling!.objects[1]).toBe(base.modeling!.objects[1])
  expect(ensureExplicitModelMaterial(next, slot.address, inventoryFor, () => 'another')).toBe(next)
})

/** Native members share one persistent scene asset after explicit assignment. */
it('creates a material without replacing any slot, then applies one by identity to all selected native meshes', () => {
  let base = addPrimitive(modelDefaults('assembly'), inventory, 'box', 'box')
  base = addPrimitive(base, inventory, 'sphere', 'sphere')
  const entered = newUnassignedModelMaterial(base, authored, 'Paint')
  expect(entered.modeling?.objects).toBe(base.modeling?.objects)
  expect(modelMaterialUsers(entered, authored, inventoryFor)).toEqual([])
  const slots = selectedModelMaterialSlots(entered, [native('box'), native('sphere')], undefined, inventoryFor)
  const result = assignOpenModelMaterial(entered, authored, slots, inventoryFor, () => 'unused')
  const reopened: Model3DData = JSON.parse(JSON.stringify(result.data))
  validateModel(reopened)
  expect(reopened.modeling?.objects.map(object => object.materialSlots?.base)).toEqual([authored.id, authored.id])
  expect(modelMaterialUsers(reopened, authored, inventoryFor).map(user => [user.name, user.slots])).toEqual([
    ['Box', ['Base']], ['Sphere', ['Base']],
  ])
  expect(entered.modeling?.objects.every(object => !object.materialSlots?.base)).toBe(true)
})

/** Imported groups resolve direct descendant slots and preserve the selected slot index. */
it('keeps a new import material unassigned and binds selected children atomically', () => {
  const base = withModelContent(modelDefaults('assembly'), inventory)
  const current = newUnassignedModelMaterial(base, importedAuthored, 'Paint')
  expect(current.content?.instances.primary.materialBindings).toBeUndefined()
  const active = { ...imported('n1'), slotId: 'p1' }
  const slots = selectedModelMaterialSlots(current, [imported('n0'), imported('n1')], active, inventoryFor)
  expect(slots).toEqual([active, { ...imported('n2'), slotId: 'p0' }])
  const assigned = assignOpenModelMaterial(current, importedAuthored, slots, inventoryFor, () => 'unused').data
  const instance = assigned.content!.instances.primary
  assertInstanceInventory(instance, inventory)
  expect(instance.materialBindings).toEqual({ n1: { p1: importedAuthored.id }, n2: { p0: importedAuthored.id } })
  expect(modelMaterialUsers(assigned, importedAuthored, inventoryFor).map(user => user.slots)).toEqual([['Slot 2'], ['Slot 1']])
  expect(current.content?.instances.primary.materialBindings).toBeUndefined()
})

/** Portable factors and graph travel across an import owner as explicit copies. */
it('assigns mixed model sources in one result and keeps provenance through save and reopen', () => {
  const base = addPrimitive(withModelContent(modelDefaults('assembly'), inventory), inventory, 'box', 'box')
  const current = newUnassignedModelMaterial(base, authored, 'Paint')
  const slots = selectedModelMaterialSlots(current, [native('box'), imported('n1'), imported('n2')], undefined, inventoryFor)
  const result = assignOpenModelMaterial(current, authored, slots, inventoryFor, () => 'copy').data
  const reopened: Model3DData = JSON.parse(JSON.stringify(result))
  validateModel(reopened)
  const instance = reopened.content!.instances.primary
  assertInstanceInventory(instance, inventory)
  expect(instance.materialBindings).toEqual({ n1: { p0: 'u_copy' }, n2: { p0: 'u_copy' } })
  expect(instance.materials.u_copy.color).toBe(reopened.modeling?.materials?.[authored.id].surface.color)
  expect(modelMaterialUsers(reopened, authored, inventoryFor).map(user => [user.name, user.copy])).toEqual([
    ['Box', false], ['n1', true], ['n2', true],
  ])
  expect(assignOpenModelMaterial(reopened, authored, slots, inventoryFor, () => 'duplicate').data).toBe(reopened)
  const importedTemplate = { kind: 'imported', instanceId: 'primary', id: 'm0' } as const
  expect(modelMaterialAssignmentReason(current, importedTemplate, slots, inventoryFor)).toMatch(/unavailable on native models/)
  expect(() => assignOpenModelMaterial(current, importedTemplate, slots, inventoryFor, () => 'bad')).toThrow(/unavailable/)
  expect(current.content?.instances.primary.materialBindings).toBeUndefined()
})
