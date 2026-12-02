import { AssetIndex } from '../asset/AssetIndex'
import { resolveInstanceLayer } from '../clone/InstanceResolver'
import { isProjectModelAsset } from '../model3d/source/projectModelScenes'
import { LayerIndex } from '../scene/LayerIndex'
import type { Asset, ChronoScene, Layer } from '../types'
import type { EditorCommand } from './commands-keyframe'
import { makeDeleteLayersCmd } from './commands-layer'
import type { HistoryState } from './history'

const mediaTypes = new Set<Asset['type']>(['image', 'video', 'audio'])

/** Find linked library media for the exact forest the layer command removes.
 * Other scenes can own a copy of a project asset even before placing it.
 * Surviving layers, the clipboard, background and editable sources can also
 * protect an asset. History snapshots keep their own media leases for Undo. */
export function planLayerMediaDeletion(history: HistoryState, rootIds: readonly string[], clipboard: readonly Layer[] = []): {
  removable: Asset[]
  retained: Asset[]
} {
  const scene = history.present
  const index = new LayerIndex(scene.layers)
  const removed = index.subtreeIds(rootIds)
  const resolve = (layer: Layer) => resolveInstanceLayer(layer, scene.layers, 0, index) ?? layer
  const removedRefs = new AssetIndex()
  removedRefs.build(scene.layers.filter(layer => removed.has(layer.id)).map(resolve))
  const attached = scene.assets.filter(asset => mediaTypes.has(asset.type) && removedRefs.getRefCount(asset.id) > 0)
  const removable: Asset[] = [], retained: Asset[] = []
  if (!attached.length) return { removable, retained }

  const otherScenes = history.workspace2D?.scenes.flatMap(entry => entry.history?.present.assets ?? []) ?? []
  const sharedIds = new Set(otherScenes.map(asset => asset.id))
  const remaining = new AssetIndex()
  remaining.build([...scene.layers.filter(layer => !removed.has(layer.id)), ...clipboard].map(resolve), scene.composition, scene.assets)
  const recipeAssets = new Set(scene.physics?.rigidBakes.flatMap(({ recipe }) =>
    recipe.fractureAppearance?.kind === 'image' ? [recipe.fractureAppearance.assetId] : []) ?? [])
  for (const asset of attached) {
    const inUse = !remaining.isOrphan(asset.id) || sharedIds.has(asset.id)
      || recipeAssets.has(asset.id) || isProjectModelAsset(scene, asset.id)
    if (inUse) retained.push(asset)
    else removable.push(asset)
  }
  return { removable, retained }
}

/** Remove explicitly approved library entries with the forest in one Undo
 * step. The caller supplies IDs checked against this source and project state.
 * The command rejects a different source and owns no filesystem operations. */
export function makeDeleteLayersWithMediaCmd(scene: ChronoScene, rootIds: readonly string[], mediaIds: readonly string[], label: string): EditorCommand {
  const selected = new Set(mediaIds)
  const removeLayers = makeDeleteLayersCmd(rootIds, label)
  return {
    label,
    execute(current) {
      if (current !== scene) throw new Error('The scene changed before deletion.')
      const next = removeLayers.execute(current)
      if (next === current || !selected.size) return next
      return { ...next, assets: next.assets.filter(asset => !selected.has(asset.id)),
        ...(next.assetCollections && { assetCollections: next.assetCollections.map(collection => ({
          ...collection, assetIds: collection.assetIds.filter(id => !selected.has(id)),
        })) }),
      }
    },
    undo: () => scene,
  }
}
