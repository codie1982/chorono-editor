'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { formatBytes } from '@/lib/format/formatBytes'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { HubBridge, Page } from '../desktopHub'
import { AdvancedFilters } from './CloudFilters'
import {
  assetKinds, dashboardLink, projectModes, switchScope, type CloudAsset, type CloudFilters,
  type CloudPage, type CloudProject, type CloudQuery, type CloudScope,
} from './model'
import styles from './CloudSearch.module.css'

type Actions = { onImport?(asset: CloudAsset): void; busy?: boolean }
type Props = Actions & { api: HubBridge; owner: string }
type Response = { query: CloudQuery; data?: CloudPage }
const labels = { all: 'All results', projects: 'Projects', assets: 'Assets' }
const icons = { images: 'image', audio: 'audio', models: 'box', video: 'film', fonts: 'font', scenes: 'layers', other: 'file' } as const
const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** Debounce edits and discard responses after replacement, account change
 * or unmount. Results are kept only for the exact request that produced them. */
function useResults(api: HubBridge, owner: string, query: CloudQuery) {
  const [response, setResponse] = useState<Response>()
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      void api.search(owner, query.scope, query.filters, query.page).then(
        data => { if (active) setResponse({ query, data }) },
        () => { if (active) setResponse({ query }) },
      )
    }, 280)
    return () => { active = false; clearTimeout(timer) }
  }, [api, owner, query])
  return response?.query === query ? response : undefined
}

/** Show the precise location, dates and byte count of each match. Project
 * scoping is local navigation. Only an explicit import action can copy bytes. */
function Matches({ page, type, query, viewAll, inspect, onImport, busy }: Actions & {
  page: Page<CloudAsset | CloudProject>; type: 'projects' | 'assets'; query: CloudQuery
  viewAll(): void; inspect(project: CloudProject): void
}) {
  if (!page.items.length) return null
  const created = query.filters.sort === 'created'
  return <section className={styles.group} aria-label={labels[type]}>
    <header>
      <h3>{labels[type]} <small>{page.items.length}{page.more && '+'}</small></h3>
      {query.scope === 'all' && page.more &&
        <button type="button" onClick={viewAll}>View all {type} <WelcomeIcon name="arrow" size={15} /></button>}
    </header>
    <ul>{page.items.map(item => {
      const asset = 'assetId' in item
      const subtitle = asset ? item.projectName + ' / ' + item.path :
        [item.modes.map(mode => projectModes[mode]).join(' · '), item.assetCount + (item.assetCount === 1 ? ' asset' : ' assets'),
          item.favorite ? 'Favorite' : ''].filter(Boolean).join(' · ')
      const time = created ? item.createdAt : item.updatedAt
      return <li key={item.projectId + (asset ? item.assetId : '')}>
        <div className={styles.name}>
          <span className={styles.icon}><WelcomeIcon name={asset ? icons[item.kind] : 'folder'} size={20} /></span>
          <div><strong title={item.name}>{item.name}</strong><span title={subtitle}>{subtitle}</span></div>
        </div>
        <div className={styles.meta}><span>{asset ? assetKinds[item.kind] : 'Project'}</span>
          <span title={item.size + ' bytes'}>{formatBytes(item.size)}</span>
          <time dateTime={time} title={(created ? 'Created ' : 'Project updated ') + time}>{date.format(new Date(time))}</time>
        </div>
        <div className={styles.actions}>
          {!asset && <button type="button" onClick={() => inspect(item)} aria-label={'View assets in ' + item.name}>View assets</button>}
          {asset && onImport ? <button className="desktop-primary" type="button" disabled={busy}
            aria-label={'Import ' + item.name} onClick={() => onImport(item)}>Import</button>
            : <a href={dashboardLink(item)} target="_blank" rel="noreferrer" aria-label={'Open ' + item.name + ' on Web'}>
              Open on Web <WelcomeIcon name="export" size={14} /></a>}
        </div>
      </li>
    })}</ul>
  </section>
}

/** One search session per signed-in profile. Parents key this component by
 * owner so a different account starts with no filters, history or results. */
export function CloudSearch({ api, owner, onImport, busy }: Props) {
  const initial: CloudScope = onImport ? 'assets' : 'all'
  const [query, setQuery] = useState<CloudQuery>({ scope: initial, filters: {}, page: 1 })
  const [previous, setPrevious] = useState<{ query: CloudQuery; name: string; id: string }>()
  const [expanded, setExpanded] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const filterId = useId()
  const result = useResults(api, owner, query)
  const { scope, filters, page } = query
  const count = Object.entries(filters).filter(([key, value]) => !['q', 'sort', 'direction'].includes(key) && value !== '').length
  const ascending = filters.direction === 'asc'
  const { projects, assets, error } = result?.data ?? {}
  const more = projects?.more || assets?.more
  const total = (projects?.items.length ?? 0) + (assets?.items.length ?? 0)

  /** Every edit resets pagination. Remove optional bounds instead of passing
   * undefined values across Electron's structured clone boundary. */
  function change(patch: CloudFilters) {
    setQuery(current => {
      const next = { ...current.filters, ...patch }
      if (next.minBytes === undefined) delete next.minBytes
      if (next.maxBytes === undefined) delete next.maxBytes
      return { ...current, filters: next, page: 1 }
    })
  }
  /** Start a fresh asset query for one project, preserving the prior page. */
  function inspect(project: CloudProject) {
    setPrevious({ query, name: project.name, id: project.projectId })
    setQuery({ scope: 'assets', filters: { projectId: project.projectId }, page: 1 })
    setExpanded(false)
    field.current?.focus()
  }
  /** Restore the prior page or start an empty session, without any disk writes. */
  function reset(next: CloudQuery = { scope: initial, filters: {}, page: 1 }) {
    setQuery(next)
    setPrevious(undefined)
    setExpanded(false)
    field.current?.focus()
  }
  /** Move focus back to the search box so paging works in short windows. */
  function go(next: CloudQuery) {
    setQuery(next)
    field.current?.focus()
  }

  return <section className={styles.search} aria-label="Search cloud projects and assets">
    {!onImport && <h2>Cloud search</h2>}
    <div className={styles.toolbar} role="search">
      <div className={styles.input}>
        <WelcomeIcon name="search" size={19} />
        <input ref={field} type="search" aria-label="Search cloud" maxLength={120} placeholder={
          scope === 'projects' ? 'Search project names or IDs' : 'Search names, paths or IDs'}
          value={filters.q ?? ''} onChange={event => change({ q: event.target.value })}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); change({}) }
          }} />
      </div>
      <button type="button" aria-expanded={expanded} aria-controls={filterId} onClick={() => setExpanded(!expanded)}>
        <WelcomeIcon name="filter" size={16} /> Filters{count > 0 && ' (' + count + ')'}</button>
      <button type="button" aria-label="Refresh results" title="Refresh results" onClick={() => setQuery({ ...query })}>
        <WelcomeIcon name="refresh" size={16} /></button>
      {(count > 0 || filters.q) && <button type="button" onClick={() => reset()}>Clear search</button>}
    </div>
    <div className={styles.navigation}>
      <div role="group" aria-label="Search in">
        {(['all', 'projects', 'assets'] as const).map(key => <button key={key} type="button" aria-pressed={scope === key}
          onClick={() => setQuery(switchScope(key, filters))}>{labels[key]}</button>)}
      </div>
      <div><select aria-label="Sort by" value={filters.sort ?? 'updated'} onChange={event => change({
        sort: event.target.value, direction: event.target.value === 'name' ? 'asc' : 'desc',
      })}>
        <option value="updated">Last updated</option><option value="created">Date added</option>
        <option value="name">Name</option><option value="size">Size</option>
      </select>
      <button type="button" aria-label={ascending ? 'Sort descending' : 'Sort ascending'}
        onClick={() => change({ direction: ascending ? 'desc' : 'asc' })}>{ascending ? 'Ascending' : 'Descending'}</button></div>
    </div>
    {previous && <div className={styles.context}>
      <button type="button" onClick={() => reset(previous.query)}>Back to results</button>
      {filters.projectId === previous.id && <strong>{previous.name}</strong>}
    </div>}
    <div id={filterId} hidden={!expanded}>
      <AdvancedFilters scope={scope} filters={filters} change={change} />
      <div className={styles.actions}>
        {scope !== 'assets' && <button type="button" onClick={() => setQuery(switchScope('assets', filters))}>Filter by type or path</button>}
        <button type="button" onClick={() => reset(switchScope(scope, { q: filters.q ?? '' }))}>Clear filters</button>
        <button className="desktop-primary" type="button" onClick={() => { setExpanded(false); field.current?.focus() }}>Show results</button>
      </div>
    </div>
    {!result ? <p role="status">Searching your cloud…</p>
      : !result.data ? <p role="alert">Cloud search is unavailable. <button type="button" onClick={() => setQuery({ ...query })}>Try again</button></p>
      : error ? <p role="alert">{error}</p>
      : <>
        <p role="status" className={total ? styles.sr : undefined}>{total ? 'Showing ' + total + ' results.' :
          page > 1 ? 'No more results.' : count || filters.q ? 'No matches. Try a shorter name or clear the filters.' : 'No synced content in this view.'}</p>
        {projects && <Matches page={projects} type="projects" query={query} inspect={inspect} viewAll={() => go(switchScope('projects', filters))} />}
        {assets && <Matches page={assets} type="assets" query={query} inspect={inspect} viewAll={() => go(switchScope('assets', filters))}
          onImport={onImport} busy={busy} />}
        {scope !== 'all' && (page > 1 || more) && <nav className={styles.pager} aria-label="Cloud search pages">
          <button type="button" disabled={page === 1} onClick={() => go({ ...query, page: page - 1 })}>Previous</button>
          <span>Page {page}</span>
          <button type="button" disabled={!more || page >= 399} onClick={() => go({ ...query, page: page + 1 })}>Next</button>
          {more && page >= 399 && <span>Use more filters to narrow these results.</span>}
        </nav>}
      </>}
  </section>
}
