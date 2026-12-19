'use client'

import { useEffect, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { desktopHub, type CloudResults, type HubOverview } from './desktopHub'
import { storageSize } from './homeData'
import styles from './HomeDashboard.module.css'

const metrics = [
  ['Cloud projects', 'folder', 'My projects'],
  ['Assets', 'layers', 'Assets'],
  ['Saved examples', 'save', 'My library'],
] as const

/** A failed reading never appears as empty storage. Only the visual meter
 * is capped at 100 percent, and reservations are shown separately. */
export function HomeCloud({ data, loading, open, refresh, detail }: {
  data?: HubOverview; loading: boolean; open(tab: string): void; refresh(): void; detail?: boolean
}) {
  const storage = data?.storage
  const counts = [data?.projects, data?.assets, data?.library?.total]
  const percent = storage?.limitBytes ? storage.usedBytes / storage.limitBytes * 100 : null
  return <>
    <div className={styles.dashboard}>
      <section className={styles.quota} aria-label="Storage usage">
        <div>
          <h2><WelcomeIcon name="assets" size={19} /> Cloud storage</h2>
          {storage ? <>
            <p title={storage.usedBytes + ' of ' + storage.limitBytes + ' bytes'}>
              <strong>{storageSize(storage.usedBytes)}</strong> / {storageSize(storage.limitBytes)}
              {percent !== null && <b>{+percent.toFixed(1)}%</b>}
            </p>
            {percent !== null && <progress aria-label="Storage used" value={Math.min(percent, 100)} max={100} />}
            <div className={styles.sectionHead}>
              <span>{storageSize(storage.availableBytes)} available</span>
              {!detail && <button onClick={() => open('Cloud storage')}>View details →</button>}
            </div>
            {(detail || storage.reservedBytes > 0) && <small>{storageSize(storage.reservedBytes)} reserved for uploads</small>}
            {storage.usedBytes > storage.limitBytes ? <small role="status">Over quota by {storageSize(storage.usedBytes - storage.limitBytes)}</small>
              : !storage.limitBytes ? <small>No storage allocated</small> : !storage.availableBytes && <small>Storage full</small>}
          </> : <p role="status">{loading ? 'Checking cloud storage…' : 'Storage unavailable'}</p>}
        </div>
      </section>
      <section className={styles.counts} aria-label="Cloud totals">
        {metrics.map(([label, icon, tab], index) => <button key={tab} onClick={() => open(tab)}>
          <span><WelcomeIcon name={icon} size={18} /></span>{label}
          <strong aria-label={counts[index] == null ? 'Unavailable' : undefined}>{counts[index]?.toLocaleString('en') ?? '—'}</strong>
          <WelcomeIcon name="chevron" size={14} />
        </button>)}
      </section>
    </div>
    {!loading && (!storage || counts.some(count => count == null) || !data?.recent) &&
      <p className={styles.note} role="status">Some Hub data is unavailable. <button onClick={refresh}>Try again</button></p>}
    {detail && storage && <dl className={styles.breakdown}>
      {Object.entries(storage).map(([field, bytes]) => <div key={field}>
        <dt>{field.replace('Bytes', '')}</dt><dd>{bytes.toLocaleString('en')} bytes</dd>
      </div>)}
    </dl>}
  </>
}

/** Search owner-scoped pages through Electron. Clicking a cloud-only project
 * lists its files without pretending a complete scene is available locally. */
export function CloudList({ owner, tab, projectId, showFiles }: {
  owner: string; tab: string; projectId?: string; showFiles(id?: string): void
}) {
  const api = desktopHub()
  const scope = tab === 'Assets' ? 'assets' : 'projects'
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<CloudResults>()
  useEffect(() => {
    if (!api) return
    let alive = true
    setResult(undefined)
    const timer = window.setTimeout(() => {
      const filters: Record<string, string> = { q: term }
      if (tab === 'Favorites') filters.favorite = 'true'
      if (projectId) filters.projectId = projectId
      void api.search(owner, scope, filters, page).then(value => {
        if (alive) setResult(value)
      }, () => { if (alive) setResult({ error: 'Could not load your files.' }) })
    }, 200)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [api, owner, tab, scope, term, page, retry, projectId])
  const rows = result?.[scope]
  return <section className={styles.list} aria-label={tab}>
    <div>
      <input type="search" maxLength={120} aria-label={'Search ' + tab} placeholder="Search in cloud…"
        value={term} onChange={event => { setTerm(event.target.value); setPage(1) }} />
      {projectId && <button onClick={() => showFiles()}>Show all assets</button>}
    </div>
    {result?.error ? <p role="alert">{result.error} <button onClick={() => setRetry(n => n + 1)}>Try again</button></p>
      : !rows ? <p role="status">Searching…</p> : !rows.items.length && <p>No results.</p>}
    {result?.projects?.items.map(item => <button key={item.projectId} onClick={() => showFiles(item.projectId)}>
      <span>{item.favorite && '★ '}{item.name}</span><small>{item.assetCount} assets · {storageSize(item.size)} · View files →</small>
    </button>)}
    {result?.assets?.items.map(item => <div key={item.projectId + item.assetId}>
      <span>{item.projectName} / {item.path}</span><small>{storageSize(item.size)}</small>
    </div>)}
    {(page > 1 || rows?.more) && <div><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      Page {page}<button disabled={!rows?.more} onClick={() => setPage(page + 1)}>Next</button></div>}
  </section>
}
