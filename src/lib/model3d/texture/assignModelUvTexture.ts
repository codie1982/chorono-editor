import type { Asset } from '../../asset/types'
import type { ModelInventory } from '../content/types'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { boundMaterialId } from '../material/importedMaterialBindings'
import { linkModelTextureInput } from '../material/modelBaseColorGraph'
import { ensureExplicitModelMaterial } from '../material/modelMaterialSlot'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import type { Model3DData } from '../types'
import type { ModelUvChannel, UvPoint } from '../uv/modelUvChannels'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { assertTextureSetInventory, modelTextureSet, withModelTextureInputImage, writeModelTextureSet,
  type ModelTextureAssignment, type ModelTextureSet } from './modelTextureSets'

/** Set and wire a base-tile image on one assignment. A newer input image
 * supersedes maps baked or reprojected for the same port and base tile.
 * An existing set keeps its UV channel and resolution. For a new set,
 * a packed tile takes precedence over an imported source resolution. Any ownership or
 * inventory failure rejects the edit before the caller publishes it. */
export function assignModelUvTexture(data: Model3DData, assignment: ModelTextureAssignment, port: MaterialTexturePortId,
  channel: ModelUvChannel, image: Pick<Asset, 'id' | 'type' | 'editableImage'>, inventory?: ModelInventory, sourceResolution?: UvPoint): Model3DData {
  const set: ModelTextureSet = modelTextureSet(data, assignment) ?? {
    id: `texture_${crypto.randomUUID().replaceAll('-', '')}`, assignment,
    uvChannelId: channel.id, resolution: channel.packing?.tiles?.[BASE_UV_TILE] ?? sourceResolution ?? [1024, 1024], images: {},
  }
  if (set.uvChannelId !== channel.id) throw new Error('The material slot uses another UV channel.')
  const edited = withModelTextureInputImage(set, port, image)
  const next = {
    ...edited,
    ...(port === 'normalMap' && edited.normalBakes && { normalBakes: edited.normalBakes.filter(bake => bake.tile !== BASE_UV_TILE) }),
    ...(port === 'aoMap' && edited.aoBakes && { aoBakes: edited.aoBakes.filter(bake => bake.tile !== BASE_UV_TILE) }),
  }
  let prepared = data
  if (assignment.kind === 'imported') {
    if (!inventory) throw new Error('The source mesh is unavailable.')
    assertTextureSetInventory(data, next, inventory)
    const { instanceId, nodeId, slotId } = assignment
    const slot = inventory.materialSlots?.[nodeId]?.find(item => item.id === slotId)
    const instance = data.content?.instances[instanceId]
    // Explicit overrides can supply the entire surface when an older loaded
    // revision has no baseline material record. Only the default needs promotion.
    if (slot && boundMaterialId(instance, nodeId, slot) === inventory.implicitMaterialId)
      prepared = ensureExplicitModelMaterial(data, { instanceId, nodeId, slotId }, () => inventory)
  } else {
    prepared = ensureExplicitModelMaterial(data, {
      instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: assignment.objectId, slotId: assignment.slotId,
    }, () => inventory)
  }
  return linkModelTextureInput(writeModelTextureSet(prepared, assignment, next), assignment, port, inventory)
}
