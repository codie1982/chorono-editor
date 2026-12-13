'use client'

import { useEffect, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { type HubFile, type LibraryExample, type SyncStatus } from './desktopHub'
import { useHubAccount } from './useHubAccount'
import styles from './DesktopHub.module.css'

/** Keep the project folder target next to the cloud chooser and sync action. */
export function HubAssetPicker({ projectKey, folder }: { projectKey: string; folder: string }) {
  const account = useHubAccount()
  const { api } = account
  const owner = account.profile?.id
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('Files')
  const [files, setFiles] = useState<HubFile[]>([])
  const [examples, setExamples] = useState<LibraryExample[]>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [reload, setReload] = useState(0)
  const [sync, setSync] = useState<SyncStatus>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setSync(undefined)
    if (owner) return api?.onSync((key, next) => { if (key === projectKey) setSync(next) })
  }, [api, projectKey, owner])
  useEffect(() => {
    setFiles([])
    setExamples([])
    if (!api || !open || !owner) return
    let current = true
    const request = kind === 'Files'
      ? api.files(page).then(result => { if (current) { setFiles(result.items); setMore(result.more) } })
      : api.library(page, true).then(result => { if (current) { setExamples(result.items); setMore(result.more) } })
    void request.catch(failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [api, owner, open, kind, page, reload])
  if (!api) return null
  const refresh = () => api.refresh(projectKey).then(result => { setSync(result); setReload(value => value + 1) })
  async function act(step: () => Promise<unknown>, close = false) {
    try { setBusy(true); setError(''); await step(); if (close) setOpen(false) }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <section aria-label="Hub assets" className={styles.assetPicker}>
    <div className={styles.actions}>
      <button className="desktop-project-button" type="button" aria-expanded={open} onClick={() => { setOpen(!open); setPage(1) }}>
        <WelcomeIcon name="plus" size={15} /> Add from Hub
      </button>
      <button className="desktop-project-button" type="button" disabled={!owner || busy} onClick={() => void act(refresh)}>
        <WelcomeIcon name="refresh" size={15} /> Refresh Hub
      </button>
    </div>
    {sync && <div role="status">
      {sync.status === 'syncing' && 'Synchronizing…'}
      {sync.status === 'synced' && !sync.localOnly?.length && 'Synced with Hub'}
      {sync.status === 'deleted' && sync.message}
      {sync.status === 'pending' && `Sync pending. ${sync.message ?? ''}`}
      {sync.conflicts?.length ? ` Conflicts kept on both devices — ${sync.conflicts.join(', ')}` : ''}
      {sync.localOnly?.length ? <details>
        <summary>Kept locally after removal or move in Hub ({sync.localOnly.length})</summary>
        <ul className={styles.ownedAssets}>{sync.localOnly.map(path => <li key={path}>{path}</li>)}</ul>
      </details> : null}
      {sync.ignored?.length ? ` ${sync.ignored.length} file(s) exceed the sync limits.` : ''}
    </div>}
    {error && <p role="alert">{error}</p>}
    {open && (owner ? <>
      <p>Destination <strong>{folder}</strong></p>
      <div className="desktop-viewport-switch" role="group" aria-label="Hub content type">
        {['Files', 'Examples'].map(value => <button key={value} type="button" aria-pressed={kind === value} onClick={() => {
          setKind(value); setPage(1); setMore(false)
        }}>{value}</button>)}
      </div>
      <ul className={styles.ownedAssets}>
        {files.map(({ asset, projectId, projectName }) => <li key={asset.id}>
          <button className="desktop-project-tree-row" type="button" disabled={busy} onClick={() => void act(() => api.importFile(projectKey, projectId, asset.id, folder), true)}>
            {asset.path.split('/').at(-1)}<small>{projectName}</small>
          </button></li>)}
        {examples.map(example => <li key={`${example.collection}/${example.slug}/${example.variant}`}>
          <button className="desktop-project-tree-row" type="button" disabled={busy} onClick={() => void act(() => api.importExample(projectKey, example, folder), true)}>
            {example.title}<small>{example.variant}</small>
          </button></li>)}
        {!files.length && !examples.length && <li>No content on this page.</li>}
      </ul>
      <div className={styles.actions}>{page > 1 && <button className="desktop-project-button" type="button" onClick={() => setPage(page - 1)}>Previous</button>}
        {more && <button className="desktop-project-button" type="button" onClick={() => setPage(page + 1)}>Next</button>}</div>
    </> : <button className="desktop-project-button" type="button" disabled={account.signingIn} onClick={() => void act(async () => { await account.signIn() })}>
      {account.signingIn ? 'Continue in browser…' : 'Sign in to browse your Hub'}
    </button>)}
  </section>
}
