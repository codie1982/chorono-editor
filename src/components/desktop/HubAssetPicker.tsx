'use client'

import { useEffect, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { type HubFile, type LibraryExample, type SyncStatus } from './desktopHub'
import { useHubAccount } from './useHubAccount'
import { HubAccountChoice } from './HubAccountChoice'
import { DownloadDialog, type DownloadRequest } from './HubDownloads'
import { DownloadActivity, downloadAmount, useDownloads } from './DownloadActivity'
import styles from './DesktopHub.module.css'

/** Keep the project folder target next to the cloud chooser and sync action. */
export function HubAssetPicker({ projectKey, folder }: { projectKey: string; folder: string }) {
  const account = useHubAccount()
  return <AccountAssets key={JSON.stringify([projectKey, folder, account.profile?.id])}
    account={account} projectKey={projectKey} folder={folder} />
}

/** Reset private file and progress state together with the destination or owner. */
function AccountAssets({ account, projectKey, folder }: {
  account: ReturnType<typeof useHubAccount>; projectKey: string; folder: string
}) {
  const [request, setRequest] = useState<DownloadRequest>()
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
  const transfers = useDownloads(owner, () => { setSync(undefined); setReload(n => n + 1) })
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
    {sync && <p role="status">{sync.status === 'synced' ? 'Synced with Hub'
      : sync.status === 'review' ? <>{downloadAmount(sync.downloads ?? 0, sync.bytesPending ?? 0, sync.unknown)}{' '}
        <button className="desktop-project-button" type="button" onClick={() => setRequest({ projectId: sync.projectId!, key: projectKey })}>Review files</button></>
      : sync.status === 'conflict' ? `Conflicts kept on both devices: ${sync.conflicts?.join(', ')}`
        : sync.status === 'pending' ? `Sync pending. ${sync.message ?? ''}` : 'Synchronizing…'}
      {sync.ignored?.length ? ` ${sync.ignored.length} file(s) exceed the sync limits.` : ''}</p>}
    {owner && (request
      ? <DownloadDialog request={request} owner={owner} items={transfers} close={() => setRequest(undefined)} />
      : <DownloadActivity owner={owner} items={transfers} />)}
    {error && <p role="alert">{error}</p>}
    {open && account.error && <p role="alert">{account.error}</p>}
    {open && !account.checking && <div className={styles.actions}>
      {!owner && !account.signingIn && <button className="desktop-project-button" type="button"
        onClick={() => void account.signIn()}>Sign in to browse your Hub</button>}
      <HubAccountChoice account={account} disabled={busy} className={styles.accountChoice + ' desktop-project-button'} />
    </div>}
    {open && owner && <>
      <p>{kind === 'Examples' ? 'Examples go to their matching project mode.' : <>Destination <strong>{folder}</strong></>}</p>
      <div className="desktop-viewport-switch" role="group" aria-label="Hub content type">
        {['Files', 'Examples'].map(value => <button key={value} type="button" aria-pressed={kind === value} onClick={() => {
          setKind(value); setPage(1); setMore(false)
        }}>{value}</button>)}
      </div>
      <ul className={styles.ownedAssets}>
        {files.map(({ asset, projectId, projectName }) => <li key={asset.id}>
          <button className="desktop-project-tree-row" type="button" disabled={busy} onClick={() => setRequest({ projectId, key: projectKey, single: { id: asset.id, folder } })}>
            {asset.path.split('/').at(-1)}<small>{projectName} · {downloadAmount(1, asset.size ?? 0, asset.size == null ? 1 : 0)}</small>
          </button></li>)}
        {examples.map(example => <li key={`${example.collection}/${example.slug}/${example.variant}`}>
          <button className="desktop-project-tree-row" type="button" disabled={busy} onClick={() => void act(async () => {
            if (await api.importExample(projectKey, example, folder)) setOpen(false)
          })}>
            {example.title}<small>{example.variant}</small>
          </button></li>)}
        {!files.length && !examples.length && <li>No content on this page.</li>}
      </ul>
      <div className={styles.actions}>{page > 1 && <button className="desktop-project-button" type="button" onClick={() => setPage(page - 1)}>Previous</button>}
        {more && <button className="desktop-project-button" type="button" onClick={() => setPage(page + 1)}>Next</button>}</div>
    </>}
  </section>
}
