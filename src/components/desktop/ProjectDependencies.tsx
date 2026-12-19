'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeRemoveUnusedAssetsCmd } from '@/lib/editor/commands-project-assets'
import { consumerKey, projectAssetIndex } from '@/lib/editor/session/ProjectAssetUsage'
import { CollectionActions } from './CollectionActions'
import styles from './ProjectDependencies.module.css'

export interface DependencyRequest { assetId?: string; unused?: boolean; trigger?: HTMLElement }
const kinds = { layer: '2D layer', background: '2D', image: 'Image', '3d': '3D scene', recipe: 'Physics', game: 'Game' }

/** Temporary inspection and multi-selection, isolated from the canvas layer
 * selection. Recheck against the live history before a single Undo step. */
export function ProjectDependencies({ editor, request, onClose }: {
  editor: EditorStateReturn; request: DependencyRequest; onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const history = editor.committedHistory
  const { assets } = history.present
  const localIds = useMemo(() => new Set(assets.map(a => a.id)), [assets])
  const { consumers, names, sources } = useMemo(() => projectAssetIndex(history), [history])
  const [query, setQuery] = useState('')
  const [unused, setUnused] = useState(!!request.unused)
  const [inspect, setInspect] = useState(request.assetId)
  const [chosen, setChosen] = useState(() => new Set(request.unused
    ? assets.filter(a => !consumers.has(a.id)).map(a => a.id) : request.assetId ? [request.assetId] : []))
  const [message, setMessage] = useState('')
  const selected = assets.filter(a => chosen.has(a.id))
  const blocked = selected.filter(a => consumers.has(a.id))
  const term = query.trim().toLowerCase()
  const matches = assets.filter(a => (!unused || !consumers.has(a.id)) && [a.name, a.type, a.id].some(v => v.toLowerCase().includes(term)))
  const hidden = selected.length - matches.filter(a => chosen.has(a.id)).length
  const current = matches.find(a => a.id === inspect) ?? matches[0]
  const owners = current ? consumers.get(current.id) ?? [] : []
  const title = request.assetId ? 'Find References' : 'Dependency Viewer'
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { element.close(); request.trigger?.focus({ preventScroll: true }) }
  }, [request])

  /** Keep the status accurate when search and selection change independently. */
  function select(ids: Set<string>) {
    setChosen(ids)
    setMessage('')
  }

  /** Format an empty, singular or plural project reference count. */
  function usage(id: string) {
    const count = consumers.get(id)?.length ?? 0
    return !count ? 'Unused' : count === 1 ? '1 reference' : count + ' references'
  }

  /** Navigation follows a consumer back to any source in this library. */
  function follow(id: string) {
    setUnused(false)
    setQuery('')
    setInspect(id)
  }

  /** Preserve the reviewed selection if the editor rejects a stale command. */
  function remove() {
    try {
      if (editor.isTransactionActive()) throw new Error('Finish editing before removing assets.')
      const command = makeRemoveUnusedAssetsCmd(editor.getCommittedHistory(), selected.map(a => a.id))
      const preview = selected.slice(0, 8).map(a => a.name).join('\n')
      const more = selected.length > 8 ? '\n… and ' + (selected.length - 8) + ' more' : ''
      const label = selected.length === 1 ? '1 unused asset' : selected.length + ' unused assets'
      if (!confirm('Remove ' + label + ' from this canvas library?\n\n' + preview + more +
        '\n\nFiles and other canvas copies will be kept.')) return
      editor.dispatchCommand(command)
      setChosen(new Set())
      setMessage('Removed ' + selected.length + '. Undo is available in the editor.')
    } catch (cause) { setMessage((cause as Error).message) }
  }
  return <dialog ref={dialog} aria-label={title} className={styles.viewer}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <div className={styles.shell}>
      <div className={styles.bar}>
        <h2>{title}</h2>
        <button type="button" onClick={onClose}>Close</button>
      </div>
      <div className={styles.bar}>
        <input type="search" aria-label="Search assets" placeholder="Search name, type or ID" value={query} onChange={e => setQuery(e.target.value)} />
        <label><input type="checkbox" checked={unused} onChange={e => setUnused(e.target.checked)} /> Unused only</label>
        <button disabled={!matches.length} onClick={() => select(new Set(matches.map(a => a.id)))}>Select visible ({matches.length})</button>
        <button disabled={!selected.length} onClick={() => select(new Set())}>Clear</button>
      </div>
      <div className={styles.split}>
        <div aria-label="Canvas assets" role="region">
          {!matches.length && <p>{!assets.length ? 'No assets in this canvas.' : term ? 'No matching assets.' : 'No unused assets.'}</p>}
          {matches.map(a => <div className={styles.row} key={a.id} data-current={a.id === current?.id}>
            <label><input type="checkbox" aria-label={'Select ' + a.name} checked={chosen.has(a.id)} onChange={() => {
              const next = new Set(chosen)
              if (next.has(a.id)) next.delete(a.id)
              else next.add(a.id)
              select(next)
            }} /></label>
            <button aria-pressed={a.id === current?.id} title={a.id} onClick={() => setInspect(a.id)}>
              <strong>{a.name}</strong><small>{a.type} · {usage(a.id)}</small>
            </button>
          </div>)}
        </div>
        <div role="region" aria-label="References" className={styles.details}>
          {current ? <>
            <h3>{current.name}</h3><small>{current.id}</small>
            {history.present.assetCollections?.filter(c => c.assetIds.includes(current.id)).map(c =>
              <small key={c.id}>Collection · {c.name}</small>)}
            {!owners.length && <p>No project references.</p>}
            {owners.map(owner => <div className={styles.owner} key={consumerKey(owner)}>
              <small>{kinds[owner.kind]} {owner.sceneName} {owner.inactive && '· Inactive'}</small>
              <strong title={owner.id}>{owner.name}</strong>
              <small>Uses</small>
              {sources.get(consumerKey(owner))?.map(id => <button key={id} title={id} disabled={!localIds.has(id) || id === current.id}
                onClick={() => follow(id)}>{names.get(id) ?? id}</button>)}
            </div>)}
          </> : <p>Select an asset to inspect its references.</p>}
        </div>
      </div>
      <CollectionActions editor={editor} ids={selected.map(a => a.id)} report={setMessage} />
      <div className={styles.bar}>
        <span role="status">
          {selected.length} selected{blocked.length > 0 && ' · ' + blocked.length + ' in use'}
          {hidden > 0 && ' · ' + hidden + ' hidden by filter'}
          {message && <small>{message}</small>}
        </span>
        {hidden > 0 && <button onClick={() => follow(selected[0].id)}>Show all</button>}
        <button disabled={!selected.length || !!blocked.length || !!hidden} onClick={remove}>Remove unused…</button>
      </div>
    </div>
  </dialog>
}
