'use client'

import { useEffect, useRef, useState } from 'react'
import { desktopHub, type DownloadFile, type DownloadOffer, type DownloadProgress, type DownloadReview } from './desktopHub'
import type { DesktopProject } from './desktopProjects'
import { DownloadActivity, DownloadModal, TransferDetails, downloadAmount, useDownloads } from './DownloadActivity'
import styles from './HubDownloads.module.css'

/** Calculate actual additional bytes, excluding deselected or matching assets. */
export function selectionAmount(files: DownloadFile[]) {
  return downloadAmount(files.length, files.reduce((n, file) => n + (file.size ?? 0), 0),
    files.filter(file => file.size == null).length)
}

export type DownloadRequest = { projectId: string; key?: string; single?: { id: string; folder: string; revision?: number } }

/** The modal is opened only by an explicit review action. Each attempt requests
 * a fresh diff, including after partial success, a stale revision or a retry. */
export function DownloadDialog({ owner, request, items, close }: {
  owner: string; request: DownloadRequest; items: DownloadProgress[]; close(): void
}) {
  const api = desktopHub()!
  const [review, setReview] = useState<DownloadReview>()
  const [ids, setIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [pending, setPending] = useState(false)
  const submitted = useRef<string>()
  const transfer = items.find(item => item.token === review?.token)
  const onClose = useRef(close)
  onClose.current = close
  useEffect(() => {
    let live = true, token = ''
    setReview(undefined); setPending(false); setError('')
    // Avoid opening two native folder pickers when React probes mount cleanup.
    void Promise.resolve().then(async () => {
      if (!live) return
      const value = await api.reviewDownloads(owner, request.projectId, request.key, request.single)
      if (!value) { if (live) onClose.current(); return }
      token = value.token
      if (!live) { void api.cancelDownloads(token); return }
      setReview(value)
      setIds(value.files.filter(file => file.action === 'missing' || file.action === 'update').map(file => file.id))
    }).catch(reason => { if (live) setError(reason.message) })
    return () => {
      live = false
      if (token && submitted.current !== token) void api.cancelDownloads(token)
    }
  }, [api, owner, request, retry])
  const selected = review?.files.filter(file => ids.includes(file.id)) ?? []
  function acknowledge() {
    if (transfer && transfer.status !== 'running') void api.dismissDownload(owner, transfer.token)
  }
  function dismiss() { acknowledge(); close() }
  function again() { acknowledge(); setRetry(value => value + 1) }
  /** Consume the approved IDs once. Native publication may still reject a local edit. */
  async function start() {
    if (!review || submitted.current === review.token || !ids.length) return
    submitted.current = review.token
    setPending(true)
    try { await api.approveDownloads(review.token, ids) }
    catch (reason) { if (submitted.current === review.token) setError((reason as Error).message) }
  }
  return <DownloadModal close={dismiss}>
    <h2>{review?.name || 'Download Hub assets'}</h2>
    {review && <p>Destination · {review.destination}</p>}
    {transfer ? <TransferDetails item={transfer} close={dismiss} error={error} retry={again} />
      : error ? <p role="alert">{error}</p>
      : !review ? <p role="status">Checking local files…</p>
      : !review.files.length ? <p role="status">No additional files to download.</p>
      : <>
        <p>Only assets are copied. Project history and timelines are not restored.</p>
        <fieldset disabled={pending} className={styles.files}>
          <legend>Choose files</legend>
          {review.files.map(file => <label key={file.id}>
            <input type="checkbox" checked={ids.includes(file.id)}
              onChange={event => setIds(event.target.checked ? [...ids, file.id] : ids.filter(id => id !== file.id))} />
            <span>{file.path}<small>{file.action === 'update' ? 'Update unchanged local version' :
              file.action === 'conflict' ? 'Conflict · save a separate copy' : file.action === 'unverified' ?
                'No checksum · save a separate copy' : 'Missing locally'}</small></span>
            <small>{downloadAmount(1, file.size ?? 0, file.size === null ? 1 : 0).split(' · ')[1]}</small>
          </label>)}
        </fieldset>
        <strong aria-live="polite">{selectionAmount(selected)}</strong>
      </>}
    {!transfer && <footer>
      <button type="button" className="desktop-project-button" onClick={dismiss}>{pending || review?.files.length === 0 ? 'Close' : 'Not now'}</button>
      {error ? <button type="button" className="desktop-project-button" onClick={again}>Review again</button>
        : !!review?.files.length && <button type="button" className="desktop-project-button" disabled={pending || !ids.length}
          onClick={() => void start()}>{pending ? 'Starting…' : 'Download'}</button>}
    </footer>}
  </DownloadModal>
}

/** Offer missing assets after login without opening a modal or creating a folder.
 * A cloud-only project can be copied into a local project or a user-picked folder. */
export function HomeDownloads({ owner, local }: { owner: string; local: DesktopProject[] }) {
  const api = desktopHub()!
  const [offers, setOffers] = useState<DownloadOffer[]>()
  const [request, setRequest] = useState<DownloadRequest>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [target, setTarget] = useState<Record<string, string>>({})
  const items = useDownloads(owner, () => setRetry(n => n + 1))
  useEffect(() => {
    let live = true
    setError(false)
    void api.discoverDownloads(owner).then(value => { if (live) setOffers(value) },
      () => { if (live) setError(true) })
    return () => { live = false }
  }, [api, owner, retry])
  useEffect(() => api.onSync((_key, value) => {
    if (value.status === 'review') setRetry(n => n + 1)
  }), [api])
  if (!offers?.length && !error && !items.length && !request) return null
  return <section className={styles.notice} aria-label="Hub downloads">
    {!request && <DownloadActivity owner={owner} items={items} />}
    {error ? <p role="status">Could not check Hub downloads. <button onClick={() => setRetry(n => n + 1)}>Check again</button></p>
      : !!offers?.length && <details>
        <summary>Available Hub assets · {downloadAmount(offers!.reduce((n, row) => n + row.count, 0),
          offers!.reduce((n, row) => n + row.bytes, 0), offers!.reduce((n, row) => n + row.unknown, 0))}</summary>
        {offers!.map(row => <div className={styles.offer} key={row.projectId}>
          <span>{row.name}<small>{downloadAmount(row.count, row.bytes, row.unknown)}</small></span>
          <select aria-label={'Destination for ' + row.name} value={target[row.projectId] ?? row.key ?? ''}
            onChange={event => setTarget({ ...target, [row.projectId]: event.target.value })}>
            <option value="">Choose folder…</option>
            {local.filter(card => card.available).map(card => <option key={card.key} value={card.key}>{card.name}</option>)}
          </select>
          <button className="desktop-project-button" disabled={items.some(item => item.projectId === row.projectId && item.status === 'running')}
            onClick={() => setRequest({ projectId: row.projectId,
            key: (target[row.projectId] ?? row.key) || undefined })}>Review files</button>
        </div>)}
      </details>}
    {request && <DownloadDialog owner={owner} request={request} items={items} close={() => setRequest(undefined)} />}
  </section>
}
