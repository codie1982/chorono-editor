import type { ModelContentInstance, ModelInventory, ModelMaterial } from '@/lib/model3d/content/types'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import type { PbrSurface } from '@/lib/model3d/material/pbrSurface'
import { primitiveSlotSurface } from '@/lib/model3d/modeling/poly/primitiveMaterialSlots'
import { importedMaterialSurface } from '@/lib/model3d/material/importedMaterialBindings'
import { updatePrimitive, type PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { Model3DData } from '@/lib/model3d/types'

export interface ModelMaterialTarget {
  title: string
  surface: PbrSurface & Partial<ModelMaterial>
  keyRoot: string
  textures?: { names: ModelInventory['textures']; colorSpaces: ModelInventory['textureColorSpaces'] }
  apply(patch: Partial<ModelMaterial>): Model3DData
}

/** Prefer a source material's label while retaining the stable asset index as the fallback. */
export function modelMaterialName(inventory: ModelInventory | undefined, id: string, instance?: ModelContentInstance): string {
  return instance?.materialAssets?.[id]?.name ?? inventory?.materialNames?.[id] ?? `Material ${id.slice(1)}`
}

/** Resolve one editable PBR source for the graph and node library.
 * The supplied draft may include a read-only baseline for a legacy import.
 * Applying a patch returns owned scene data through the same command path. */
export function modelMaterialTarget(data: Model3DData, selection: ModelSelection | undefined, primitive: PrimitiveObject | undefined,
  inventory: ModelInventory | undefined, slot: string | undefined): ModelMaterialTarget | undefined {
  const nativeId = primitive && slot ? primitive.materialSlots?.[slot] : undefined
  const nativeAsset = nativeId ? data.modeling?.materials?.[nativeId] : undefined
  if (primitive && nativeId && nativeAsset) return {
    title: `${primitive.name} · ${nativeAsset.name}`,
    surface: nativeAsset.surface,
    keyRoot: `model3d.modeling.materials.${nativeId}.surface`,
    apply(patch) {
      return { ...data, modeling: { ...data.modeling!, materials: { ...data.modeling!.materials,
        [nativeId]: { ...nativeAsset, surface: { ...nativeAsset.surface, ...patch } } } } }
    },
  }
  if (primitive) return {
    title: primitive.name,
    surface: primitiveSlotSurface(data.modeling, primitive, 'base'),
    keyRoot: `model3d.modeling.objectsById.${primitive.id}`,
    apply(patch) {
      const { color, ...material } = patch
      return updatePrimitive(data, primitive.id, value => ({ ...value, color: color ?? value.color, material: { ...value.material, ...material } }))
    },
  }
  if (!selection || !inventory || !slot) return undefined
  const instance = data.content?.instances[selection.instanceId]
  if (!instance) return undefined
  const surface = importedMaterialSurface(instance, inventory, slot)
  if (!surface) return undefined
  const node = instance.nodes[selection.nodeId]
  const name = node?.name ?? inventory.nodes.find(value => value.id === selection.nodeId)?.name ?? instance.name
  return {
    title: `${name} · ${modelMaterialName(inventory, slot, instance)}`,
    surface,
    keyRoot: `model3d.content.instances.${selection.instanceId}.materials.${slot}`,
    textures: { names: inventory.textures, colorSpaces: inventory.textureColorSpaces },
    apply(patch) {
      const next = structuredClone(data)
      next.content!.instances[selection.instanceId].materials[slot] = { ...structuredClone(surface), ...patch }
      return next
    },
  }
}
