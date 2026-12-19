import type { HistoryState } from '../../editor/history'
import { consumerKey, projectAssetIndex } from '../../editor/session/ProjectAssetUsage'

/** Page through active library records or through one asset's consumers.
 * Forward links include sibling sources for that consumer. No media bytes. */
export function readDependencies(history: HistoryState, { assetId, unusedOnly, offset = 0, limit = 50 }: {
  assetId?: string; unusedOnly?: boolean; offset?: number; limit?: number
}) {
  const { consumers, sources, names } = projectAssetIndex(history)
  if (assetId) {
    if (unusedOnly) throw new Error('Choose an asset or the unused filter.')
    if (!names.has(assetId)) throw new Error('Unknown project asset.')
    const owners = consumers.get(assetId) ?? []
    return { assetId, name: names.get(assetId), referenced: !!owners.length, total: owners.length, offset,
      consumers: owners.slice(offset, offset + limit).map(owner => ({ ...owner, assetIds: sources.get(consumerKey(owner)) })) }
  }
  const rows = history.present.assets.filter(a => !unusedOnly || !consumers.has(a.id))
  return { total: rows.length, offset, collections: history.present.assetCollections ?? [], assets: rows.slice(offset, offset + limit).map(({ id, name, type }) =>
    ({ id, name, type, references: consumers.get(id)?.length ?? 0 })) }
}
