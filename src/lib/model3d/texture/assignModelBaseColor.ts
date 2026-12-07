import type { Asset } from '../../asset/types'
import type { ModelInventory } from '../content/types'
import { evaluatePolyObject } from '../modeling/poly/evaluatePolyObject'
import type { Model3DData } from '../types'
import { importedUvChannels } from '../uv/importedUvChannels'
import { validUvResolution } from '../uv/uvMetricSpace'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { assertTextureSetInventory, modelTextureSet, withModelBaseColorImage, writeModelTextureSet, type ModelTextureAssignment, type ModelTextureSet } from './modelTextureSets'

/** Write one static Base Color source on an exact primitive or imported slot.
 * Reuse an existing set's UV selection. A first assignment selects the
 * explicit offered channel or the mesh's base UV, preserving scene geometry. */
export function assignModelBaseColor(data: Model3DData, target: ModelTextureAssignment, asset: Asset | undefined,
  inventory?: ModelInventory, preferredChannel?: string): Model3DData {
  const existing = modelTextureSet(data, target)
  if (!existing && !asset) return data
  const channels = target.kind === 'primitive'
    ? data.modeling?.objects.filter(object => object.id === target.objectId).flatMap(object => evaluatePolyObject(object).uv.channels)
    : (() => {
      const instance = data.content?.instances[target.instanceId]
      const mesh = inventory?.uvMeshes?.[target.nodeId]?.find(mesh => mesh.id === target.meshId)
      return mesh && importedUvChannels(mesh, instance?.meshUvs?.[target.nodeId]?.[target.meshId])
    })()
  const channel = channels?.find(value => value.id === (existing?.uvChannelId ?? preferredChannel))
    ?? (!existing ? channels?.find(value => value.set === 0) ?? channels?.[0] : undefined)
  if (!channel) throw new Error('Choose a mesh with an available UV channel before assigning Base Color.')
  const nativeResolution = asset && [asset.width, asset.height]
  const set: ModelTextureSet = existing ?? {
    id: `texture_${crypto.randomUUID().replaceAll('-', '')}`, assignment: target, uvChannelId: channel.id,
    resolution: channel.packing?.tiles?.[BASE_UV_TILE] ?? (validUvResolution(nativeResolution) ? nativeResolution : [1024, 1024]),
    images: {},
  }
  const next = withModelBaseColorImage(set, asset)
  if (target.kind === 'imported') {
    if (!inventory) throw new Error('The source mesh is unavailable.')
    assertTextureSetInventory(data, next, inventory)
  }
  return next === existing ? data : writeModelTextureSet(data, target, next)
}
