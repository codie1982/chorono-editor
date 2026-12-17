import type { AssetCollection } from '../asset/types'
import type { ChronoScene } from '../types'
import type { EditorCommand } from './commands-keyframe'

export type CollectionEdit = { assetIds: string[] } & (
  { operation: 'create'; name: string } |
  { operation: 'add' | 'detach'; collectionId: string } |
  { operation: 'move'; collectionId: string; fromId: string }
)

/** Append missing IDs in selection order. Preserve the original object when
 * all are members. The legacy single-ID import command shares this rule. */
export function appendMembers(collection: AssetCollection, ids: readonly string[]) {
  const members = new Set(collection.assetIds)
  const additions = ids.filter(id => !members.has(id))
  return additions.length ? { ...collection, assetIds: [...collection.assetIds, ...additions] } : collection
}

/** Validate the complete selection before editing this canvas's collections.
 * A move affects only its named source and destination. Neither asset records
 * nor material bindings change. Allocate a new ID once for deterministic redo. */
export function makeAssetCollectionCmd(scene: ChronoScene, edit: CollectionEdit): EditorCommand & { collectionId: string } {
  if (!edit || !['create', 'add', 'move', 'detach'].includes(edit.operation) || !Array.isArray(edit.assetIds))
    throw new Error('Invalid collection operation.')
  const ids = new Set(edit.assetIds)
  const available = new Set(scene.assets.map(a => a.id))
  if (!ids.size || ids.size !== edit.assetIds.length || edit.assetIds.some(id => !available.has(id)))
    throw new Error('Select existing, distinct assets.')
  const collections = scene.assetCollections ?? []
  const collectionId = edit.operation === 'create' ? crypto.randomUUID() : edit.collectionId
  let result: AssetCollection[]
  if (edit.operation === 'create') {
    const name = typeof edit.name === 'string' ? edit.name.trim().normalize('NFC') : ''
    if (!name || name.length > 80 || collections.some(c => c.name.trim().normalize('NFC').toLowerCase() === name.toLowerCase()))
      throw new Error('Choose a unique collection name of 1–80 characters.')
    result = [...collections, { id: collectionId, name, assetIds: edit.assetIds.slice() }]
  } else {
    const destination = collections.find(c => c.id === collectionId)
    if (!destination) throw new Error('Unknown collection.')
    const from = edit.operation === 'move' ? edit.fromId : edit.operation === 'detach' ? collectionId : undefined
    if (edit.operation === 'move' && (!from || from === collectionId)) throw new Error('Choose a different source collection.')
    if (from) {
      const members = new Set(collections.find(c => c.id === from)?.assetIds)
      if (edit.assetIds.some(id => !members.has(id))) throw new Error('Every asset must belong to the source collection.')
    }
    result = collections.map(c => c.id === from ? { ...c, assetIds: c.assetIds.filter(id => !ids.has(id)) }
      : c === destination ? appendMembers(c, edit.assetIds) : c)
  }
  const changed = result.some((collection, index) => collection !== collections[index])
  return {
    collectionId, label: 'Organize asset collection',
    execute(current) {
      if (current !== scene) throw new Error('The collection changed. Review the selection again.')
      return changed ? { ...current, assetCollections: result } : current
    },
    undo: () => scene,
  }
}
