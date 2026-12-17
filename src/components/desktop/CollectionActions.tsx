import { useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeAssetCollectionCmd, type CollectionEdit } from '@/lib/editor/commands-asset-collections'
import styles from './ProjectDependencies.module.css'

/** Operate on the checked IDs, independent of the asset being inspected.
 * Offer only common source collections for a move or a detach. */
export function CollectionActions({ editor, ids, report }: {
  editor: EditorStateReturn; ids: string[]; report(message: string): void
}) {
  const [operation, setOperation] = useState<CollectionEdit['operation']>('create')
  const [name, setName] = useState('')
  const [from, setFrom] = useState('')
  const [target, setTarget] = useState('')
  const collections = editor.committedHistory.present.assetCollections ?? []
  const common = collections.filter(c => {
    const members = new Set(c.assetIds)
    return ids.length && ids.every(id => members.has(id))
  })
  const fromId = common.find(c => c.id === from)?.id ?? common[0]?.id
  const targets = collections.filter(c => operation !== 'move' || c.id !== fromId)
  const collectionId = targets.find(c => c.id === target)?.id ?? targets[0]?.id
  const source = operation === 'move' || operation === 'detach'
  const destination = operation === 'move' || operation === 'add'
  const ready = ids.length && (!source || fromId) && (!destination || collectionId) && (operation !== 'create' || name.trim())

  /** Resolve fresh source on submit and leave the selection usable after an error. */
  function apply() {
    if (!ready) return
    try {
      if (editor.isTransactionActive()) throw new Error('Finish editing before changing collections.')
      const scene = editor.getCommittedHistory().present
      const edit: CollectionEdit = operation === 'create' ? { operation, name, assetIds: ids }
        : operation === 'move' ? { operation, collectionId, fromId, assetIds: ids }
        : { operation, collectionId: operation === 'detach' ? fromId : collectionId, assetIds: ids }
      const command = makeAssetCollectionCmd(scene, edit)
      if (command.execute(scene) === scene) return report('Already in this collection.')
      editor.dispatchCommand(command)
      setName('')
      report('Collection updated.')
    } catch (cause) { report((cause as Error).message) }
  }

  return <form className={styles.bar} onSubmit={event => { event.preventDefault(); apply() }}>
    <select aria-label="Collection action" value={operation} onChange={e => setOperation(e.target.value as CollectionEdit['operation'])}>
      <option value="create">New collection</option>
      <option value="add">Add to collection</option>
      <option value="move">Move between collections</option>
      <option value="detach">Remove from collection</option>
    </select>
    {operation === 'create' && <input type="text" aria-label="Collection name" placeholder="Collection name" value={name}
      maxLength={80} onChange={e => setName(e.target.value)} />}
    {source && <select aria-label="Source collection" value={fromId ?? ''} onChange={e => setFrom(e.target.value)}>
      {!common.length && <option value="">No shared collection</option>}
      {common.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>}
    {destination && <select aria-label="Destination collection" value={collectionId ?? ''} onChange={e => setTarget(e.target.value)}>
      {!targets.length && <option value="">No destination</option>}
      {targets.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>}
    <button type="submit" disabled={!ready}>Apply to {ids.length}</button>
  </form>
}
