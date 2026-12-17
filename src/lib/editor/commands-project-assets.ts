import type { EditorCommand } from './commands-keyframe'
import type { HistoryState } from './history'
import { projectAssetIndex } from './session/ProjectAssetUsage'

/** Remove reviewed records only from this canvas library. Other canvas copies
 * and physical files retain their owners. Reject the whole set on any usage
 * or stale source. Call immediately with the current committed history. */
export function makeRemoveUnusedAssetsCmd(history: HistoryState, assetIds: readonly string[]): EditorCommand {
  const source = history.present
  const selected = new Set(assetIds)
  const assets = source.assets.filter(asset => !selected.has(asset.id))
  if (!selected.size || selected.size !== assetIds.length || assets.length + selected.size !== source.assets.length)
    throw new Error('Select existing, distinct assets.')
  const { consumers } = projectAssetIndex(history)
  for (const id of assetIds) {
    const owner = consumers.get(id)?.[0]
    if (owner) throw new Error('Asset ' + id + ' is used by ' + [owner.sceneName, owner.name].filter(Boolean).join(' / ') + '. Review references first.')
  }
  return {
    label: 'Remove unused assets',
    execute(scene) {
      if (scene !== source) throw new Error('The library changed. Review references again.')
      return { ...scene, assets, ...(scene.assetCollections && { assetCollections: scene.assetCollections.map(collection =>
        collection.assetIds.some(id => selected.has(id))
          ? { ...collection, assetIds: collection.assetIds.filter(id => !selected.has(id)) } : collection) }) }
    },
    undo: () => source,
  }
}
