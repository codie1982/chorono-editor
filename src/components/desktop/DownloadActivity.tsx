'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { desktopHub, type DownloadProgress } from './desktopHub'
import styles from './HubDownloads.module.css'

/** Format byte totals consistently from the review through publication. */
function binarySize(bytes: number) {
  const unit = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : bytes >= 1024 ? 1 : 0
  return (bytes / 1024 ** unit).toLocaleString('en', { maximumFractionDigits: 2 }) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][unit]
}

/** Unknown remote sizes never represent zero bytes. */
export function downloadAmount(count: number, bytes: number, unknown = 0) {
  return count + (count === 1 ? ' file · ' : ' files · ') +
    (unknown === count && count > 0 ? 'Size unknown' : binarySize(bytes) + (unknown ? ' + ' + unknown + ' of unknown size' : ''))
}

/** Subscribe before reading. A later event supersedes the entire initial
 * snapshot, including dismissals. Unmounting releases only the subscription. */
export function useDownloads(owner: string | undefined, finished: () => void) {
  const [items, setItems] = useState<DownloadProgress[]>([])
  const onFinished = useRef(finished)
  onFinished.current = finished
  const api = desktopHub()
  useEffect(() => {
    if (!owner || !api) return
    let current = true, received = false
    let previous: DownloadProgress[] = []
    const unsubscribe = api.onDownload(snapshot => {
      if (!current || snapshot.owner !== owner) return
      received = true
      if (snapshot.items.some(item => item.status !== 'running' &&
        !previous.some(old => old.token === item.token && old.status === item.status))) onFinished.current()
      previous = snapshot.items
      setItems(previous)
    })
    void api.listDownloads(owner).then(value => {
      if (current && !received) { previous = value; setItems(value) }
    }).catch(() => { /* A login can end while reading its initial snapshot. */ })
    return () => { current = false; unsubscribe() }
  }, [api, owner])
  return items
}

/** The native dialog traps focus. Escape defers a review or backgrounds an
 * approved transfer. Returning to the original control is best effort. */
export function DownloadModal({ close, children }: { close(): void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    const previous = element.ownerDocument.activeElement as HTMLElement | null
    element.showModal()
    return () => { element.close(); previous?.focus() }
  }, [])
  return <dialog ref={dialog} className={styles.dialog} aria-label="Download Hub assets"
    onCancel={event => { event.preventDefault(); close() }}>{children}</dialog>
}

/** Reserve 100% for verified publication. Never estimate unknown lengths. */
function percent(item: DownloadProgress) {
  if (item.status === 'completed') return 100
  if (!item.totalBytes) return undefined
  return Math.min(99, Math.floor(100 * item.received / item.totalBytes))
}

/** Use the same native progress element in the summary and detail views. */
function Meter({ item }: { item: DownloadProgress }) {
  return <progress className={styles.meter} aria-label={'Download progress for ' + item.name}
    max={100} value={percent(item)} />
}

/** Keep status announcements at file boundaries instead of reading every chunk. */
function label(item: DownloadProgress) {
  switch (item.status) {
    case 'failed': return 'Download failed'
    case 'cancelled': return 'Download cancelled'
    case 'completed': return 'Downloaded ' + downloadAmount(item.count, item.bytes)
    case 'running': return !item.path ? (item.count ? 'Saving files…' : 'Checking files…') :
      item.totalBytes && item.received >= item.totalBytes ? 'Verifying files…' : 'Downloading'
  }
}

/** Foreground controls operate on the existing native transfer. Hiding this
 * view does not call cancel. Only terminal results can be acknowledged. */
export function TransferDetails({ item, close, error, retry }: {
  item: DownloadProgress; close(): void; error?: string; retry?(): void
}) {
  const [stopping, setStopping] = useState(false)
  const [cancelError, setCancelError] = useState(false)
  const running = item.status === 'running'
  const value = percent(item)
  function cancel() {
    setStopping(true)
    setCancelError(false)
    void desktopHub()!.cancelDownloads(item.token).catch(() => { setStopping(false); setCancelError(true) })
  }
  return <>
    <div className={styles.transfer}>
      <div className={styles.stats}>
        <strong role="status">{running && stopping ? 'Cancelling…' : label(item)}</strong>
        {value != null && <strong>{value}%</strong>}
      </div>
      {(running || item.status === 'completed') && <Meter item={item} />}
      <div className={styles.stats}>
        <span>{item.count} of {item.total} files saved</span>
        <span>{binarySize(item.received)} / {item.totalBytes == null ? 'Size unknown' : binarySize(item.totalBytes)}</span>
      </div>
      {item.path && <small>{item.path}</small>}
    </div>
    {item.status === 'failed' && <p role="alert">{error || 'Review the remaining files and try again.'}</p>}
    {running && cancelError && <p role="alert">Could not cancel. Try again.</p>}
    {running && <p>Downloads continue while Chorono stays open. Check progress in Home or Project.</p>}
    <footer>
      {running && <button type="button" className="desktop-project-button" disabled={stopping}
        onClick={cancel}>Cancel download</button>}
      <button type="button" className="desktop-project-button" onClick={close}>{running ? 'Run in background' : 'Close'}</button>
      {item.status === 'failed' && retry && <button type="button" className="desktop-project-button" onClick={retry}>Review again</button>}
    </footer>
  </>
}

/** Persistent compact rows also surface results that arrived while this view
 * was closed. Opening a row never issues a second review or transfer. */
export function DownloadActivity({ owner, items }: { owner: string; items: DownloadProgress[] }) {
  const [token, setToken] = useState<string>()
  const active = items.find(item => item.token === token)
  function close() {
    if (active && active.status !== 'running') void desktopHub()!.dismissDownload(owner, active.token)
    setToken(undefined)
  }
  if (!items.length) return null
  return <div className={styles.activity} aria-label="Hub transfers" role="group">
    {items.map(item => <button type="button" key={item.token} className={styles.resume}
      onClick={() => setToken(item.token)} aria-haspopup="dialog">
      <span className={styles.stats}><strong>{item.name}</strong>
        <span>{item.status === 'running' && percent(item) != null ? percent(item) + '% · ' : ''}{label(item)}</span>
      </span>
      {item.status === 'running' && <Meter item={item} />}
      <small>{item.status === 'running' ? 'Show progress' : 'View details'}</small>
    </button>)}
    {active && <DownloadModal close={close}>
      <h2>{active.name}</h2>
      <p>Destination · {active.destination}</p>
      <TransferDetails item={active} close={close} />
    </DownloadModal>}
  </div>
}
