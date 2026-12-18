import type { ModelContentInstance, ModelInventory, ModelMaterial } from '@/lib/model3d/content/types'
import type { PbrSurface } from '@/lib/model3d/material/pbrSurface'
import type { ModelMaterialInventory, OpenModelMaterial } from '@/lib/model3d/material/modelMaterialAssignment'
import { primitiveSlotSurface } from '@/lib/model3d/modeling/poly/primitiveMaterialSlots'
import { importedMaterialSurface } from '@/lib/model3d/material/importedMaterialBindings'
import { updatePrimitive } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { Model3DData } from '@/lib/model3d/types'

export interface ModelMaterialTarget {
  title: string
  surface: PbrSurface & Partial<ModelMaterial>
  keyRoot: string
  textures?: { names: ModelInventory['textures']; colorSpaces: ModelInventory['textureColorSpaces']; sampling?: ModelInventory['textureSampling'] }
  apply(patch: Partial<ModelMaterial>): Model3DData
}

/** Prefer a source material's label while retaining the stable asset index as the fallback. */
export function modelMaterialName(inventory: ModelInventory | undefined, id: string, instance?: ModelContentInstance): string {
  return instance?.materialAssets?.[id]?.name ?? inventory?.materialNames?.[id] ?? `Material ${id.slice(1)}`
}

/** Resolve one editable PBR source for the graph and node library.
 * The supplied draft may include a read-only baseline for a legacy import.
 * Applying a patch returns owned scene data through the same command path. */
export function modelMaterialTarget(data: Model3DData, material: OpenModelMaterial | undefined,
  inventoryFor: ModelMaterialInventory): ModelMaterialTarget | undefined {
  const nativeId = material?.kind === 'native' ? material.id : undefined
  const nativeAsset = nativeId ? data.modeling?.materials?.[nativeId] : undefined
  if (nativeId && nativeAsset) return {
    title: nativeAsset.name,
    surface: nativeAsset.surface,
    keyRoot: `model3d.modeling.materials.${nativeId}.surface`,
    apply(patch) {
      return { ...data, modeling: { ...data.modeling!, materials: { ...data.modeling!.materials,
        [nativeId]: { ...nativeAsset, surface: { ...nativeAsset.surface, ...patch } } } } }
    },
  }
  const primitive = material?.kind === 'surface' && data.modeling?.objects.find(object => object.id === material.objectId)
  if (primitive) return {
    title: primitive.name,
    surface: primitiveSlotSurface(data.modeling, primitive, 'base'),
    keyRoot: `model3d.modeling.objectsById.${primitive.id}`,
    apply(patch) {
      const { color, ...material } = patch
      return updatePrimitive(data, primitive.id, value => ({ ...value, color: color ?? value.color, material: { ...value.material, ...material } }))
    },
  }
  if (material?.kind !== 'imported') return undefined
  const { instanceId, id: slot } = material
  const inventory = inventoryFor(instanceId)
  const instance = data.content?.instances[instanceId]
  if (!instance || !inventory || instance.revision !== inventory.revision) return undefined
  const surface = importedMaterialSurface(instance, inventory, slot)
  if (!surface) return undefined
  return {
    title: `${instance.name} · ${modelMaterialName(inventory, slot, instance)}`,
    surface,
    keyRoot: `model3d.content.instances.${instanceId}.materials.${slot}`,
    textures: { names: inventory.textures, colorSpaces: inventory.textureColorSpaces, sampling: inventory.textureSampling },
    apply(patch) {
      return { ...data, content: { ...data.content!, instances: { ...data.content!.instances,
        [instanceId]: { ...instance, materials: { ...instance.materials, [slot]: { ...surface, ...patch } } },
      } } }
    },
  }
}
