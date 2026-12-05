import type { Asset } from '../../asset/types'
import type { ModelInventory } from '../content/types'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { linkModelTextureInput } from '../material/modelBaseColorGraph'
import type { Model3DData } from '../types'
import type { ModelUvChannel } from '../uv/modelUvChannels'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { assertTextureSetInventory, modelTextureSet, withModelTextureInputImage, writeModelTextureSet,
  type ModelTextureAssignment, type ModelTextureSet } from './modelTextureSets'

/** Set and wire a base-tile image on one assignment. A newer input image
 * supersedes maps baked or reprojected for the same port and base tile.
 * An existing set keeps its UV channel and resolution. Any ownership or
 * inventory failure rejects the edit before the caller publishes it. */
export function assignModelUvTexture(data: Model3DData, assignment: ModelTextureAssignment, port: MaterialTexturePortId,
  channel: ModelUvChannel, image: Pick<Asset, 'id' | 'type' | 'editableImage'>, inventory?: ModelInventory): Model3DData {
  const set: ModelTextureSet = modelTextureSet(data, assignment) ?? {
    id: `texture_${crypto.randomUUID().replaceAll('-', '')}`, assignment,
    uvChannelId: channel.id, resolution: channel.packing?.tiles?.[BASE_UV_TILE] ?? [1024, 1024], images: {},
  }
  if (set.uvChannelId !== channel.id) throw new Error('The material slot uses another UV channel.')
  const edited = withModelTextureInputImage(set, port, image)
  const next = {
    ...edited,
    ...(port === 'normalMap' && edited.normalBakes && { normalBakes: edited.normalBakes.filter(bake => bake.tile !== BASE_UV_TILE) }),
    ...(port === 'aoMap' && edited.aoBakes && { aoBakes: edited.aoBakes.filter(bake => bake.tile !== BASE_UV_TILE) }),
  }
  if (assignment.kind === 'imported') {
    if (!inventory) throw new Error('The source mesh is unavailable.')
    assertTextureSetInventory(data, next, inventory)
  }
  return linkModelTextureInput(writeModelTextureSet(data, assignment, next), assignment, port, inventory)
}
