'use client'

import type { MutableRefObject } from 'react'
import type { GalleryPosition } from './useHomeNavigation'
import { useCallback, useEffect, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { type ExampleCard, type ExampleCollection, type HubExample, type LibraryExample } from './desktopHub'
import { useHubAccount } from './useHubAccount'
import styles from './DesktopHub.module.css'

const keyOf = (item: { collection: string; slug: string }) => item.collection + '/' + item.slug
const libraryUrl = 'https://www.chorono.com/animations'
const examplesPerPage = 12

/** Show published samples and the signed-in user's saved example variants. */
export function HubGallery({ library, onOpen, onSaved, onPreview, position }: {
  position?: MutableRefObject<GalleryPosition | undefined>
  library: boolean; onOpen(item: HubExample): Promise<boolean>; onSaved?(): void; onPreview?(card: ExampleCard): void
}) {
  const account = useHubAccount()
  const { api } = account
  const owner = account.profile?.id
  const [examples, setExamples] = useState<ExampleCard[]>([])
  const [saved, setSaved] = useState<LibraryExample[]>([])
  const [query, setQuery] = useState(position?.current?.query ?? '')
  const [collections, setCollections] = useState<ExampleCollection[]>([])
  const [collectionSlug, setCollectionSlug] = useState(position?.current?.collectionSlug ?? '')
  const [page, setPage] = useState(position?.current?.page ?? 1)
  useEffect(() => { if (position) position.current = { query, collectionSlug, page } }, [position, query, collectionSlug, page])
  const [catalogError, setCatalogError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!api || library) { setLoading(false); return }
    let current = true
    void api.exampleCollections().then(items => {
      if (current) setCollections(items)
    }).catch(() => {
      if (current) setCatalogError('The collection list is temporarily unavailable.')
    })
    void (async () => {
      const all: ExampleCard[] = []
      for (let next = 1; current; next++) {
        const result = await api.examples(next)
        all.push(...result.items)
        if (!result.more || !current) break
      }
      if (current) setExamples(all)
    })().catch(() => { if (current) setCatalogError('The example catalog is temporarily unavailable.') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [api, library])
  useEffect(() => {
    setSaved([])
    if (!api || !owner) return
    let current = true
    void (async () => {
      const items: LibraryExample[] = []
      for (let page = 1; page <= 1000 && current; page++) {
        const result = await api.library(page)
        items.push(...result.items)
        if (!result.more) break
      }
      if (current) setSaved(existing => [...items.filter(item => !existing.some(saved => keyOf(saved) === keyOf(item) && saved.variant === item.variant)), ...existing])
    })().catch(() => { if (current) setMessage('The library is temporarily unavailable.') })
    return () => { current = false }
  }, [api, owner])
  const search = query.toLowerCase().trim()
  const matches = (title: string) => title.toLowerCase().includes(search)
  const collection = collections.find(item => item.slug === collectionSlug)
  const visible = examples.filter(item => (!collectionSlug ||
    item.collection === collectionSlug || item.secondaryCollections.includes(collectionSlug)) && matches(item.title))
  const pageCount = Math.max(1, Math.ceil(visible.length / examplesPerPage))
  const firstExample = (page - 1) * examplesPerPage

  const canOpen = (item: LibraryExample) => Boolean(item.projectId || item.importable === true ||
    item.variant === 'default' && examples.some(example => keyOf(example) === keyOf(item) && example.importable))

  function selectCollection(slug: string) {
    setCollectionSlug(slug)
    setPage(1)
  }
  async function act(key: string, step: () => Promise<unknown>) {
    try { setMessage(''); setBusy(key); await step() }
    catch (error) { setMessage((error as Error).message) }
    finally { setBusy('') }
  }
  const saveToLibrary = useCallback(async (item: ExampleCard) => {
    if (!api || !owner) return
    const detail = item.importable ? await api.example(item.collection, item.slug) : undefined
    const variant = detail?.variants.find(entry => entry.key === 'default') ?? detail?.variants[0]
    const result = await api.saveExample({
      collection: item.collection, slug: item.slug, variant: variant?.key ?? 'default',
    })
    setSaved(list => [...list.filter(entry => !(keyOf(entry) === keyOf(result) && entry.variant === result.variant)), result])
    onSaved?.()
    setMessage('Project copied to your library.')
  }, [api, owner, onSaved])

  return <section className={styles.gallery} aria-labelledby="hub-gallery-title">
    <div className={styles.galleryHeading}>
      <h2 id="hub-gallery-title">{library ? 'My library' : 'Chorono Web Examples'}</h2>
      <label className={`desktop-project-filter ${styles.search}`}><span className={styles.sr}>Search {library ? 'library' : 'examples'}</span>
        <input type="search" value={query} onChange={event => {
          setQuery(event.target.value)
          setPage(1)
        }} placeholder={library ? 'Search library…' : 'Search examples…'} />
      </label>
      {!library && <a className={styles.galleryLink} href={collection ? libraryUrl + '/' + collection.slug : libraryUrl}
        target="_blank" rel="noreferrer">{collection ? 'View collection on Web' : 'All examples'} ↗</a>}
    </div>
    {message && <p role="status" className={styles.status}>{message}</p>}
    {library ? !owner ? <button className="desktop-project-button" type="button" onClick={() => void account.signIn()}>Sign in to open your library</button>
      : <ul className={styles.libraryRows}>{saved.filter(item => matches(item.title)).map(item =>
        <li key={keyOf(item) + '/' + item.variant}>
          <strong>{item.title}</strong><small>{item.variant}</small>
          {!canOpen(item)
            ? <a className={styles.galleryLink} target="_blank" rel="noreferrer" href={'https://www.chorono.com' + (item.path ?? '/animations/' + keyOf(item))}>View on Web ↗</a>
            : <button className="desktop-project-button" disabled={!!busy} type="button" onClick={() => void act(keyOf(item), () => onOpen(item))}>Open in Editor</button>}
        </li>)}
        {!saved.filter(item => matches(item.title)).length && <li>No saved examples match this view.</li>}
      </ul>
      : <>
        <div className={`desktop-viewport-switch ${styles.collectionTabs}`} role="group" aria-label="Animation collections">
          <button type="button" aria-pressed={collectionSlug === ''} onClick={() => selectCollection('')}>Overview</button>
          {collections.map(item => <button type="button" key={item.slug}
            aria-pressed={collectionSlug === item.slug} onClick={() => selectCollection(item.slug)}>{item.name}</button>)}
        </div>
        {collection && <header className={styles.collectionIntro}>
          <h3>{collection.title}</h3>
          {collection.description && <p>{collection.description}</p>}
        </header>}
        {catalogError && <p role="status" className={styles.status}>{catalogError}</p>}
        {loading ? <p role="status">Loading published examples…</p>
          : visible.length > 0 ? <div className={styles.cards}>
            {visible.slice(firstExample, firstExample + examplesPerPage).map(item => {
              const savedItem = saved.find(entry => keyOf(entry) === keyOf(item) && entry.variant === 'default')
              return <article className="desktop-surface" key={keyOf(item)}>
                {/* The main process restricts artwork to official Chorono origins. */}
                {item.cover ? <img src={item.cover} alt="" width={480} height={270} loading="lazy" />
                  : <div aria-hidden="true" className={styles.placeholder}><WelcomeIcon name="image" size={38} /></div>}
                <h3>{item.title}</h3>
                {item.format && <p className={styles.cardFormat}>{item.format}</p>}
                {item.description && <p className={styles.cardDescription}>{item.description}</p>}
                <div className={styles.cardActions}>
                  {onPreview && item.importable && <button className="desktop-project-button" type="button" disabled={!!busy}
                    data-home-card={keyOf(item)} onClick={() => onPreview(item)}>Preview</button>}
                  {savedItem && canOpen(savedItem)
                    ? <button className="desktop-project-button" type="button" disabled={!!busy} onClick={() => void act(keyOf(item), () => onOpen(savedItem))}>Open in Editor</button>
                    : item.importable && <button className="desktop-project-button" type="button" disabled={!!busy || account.signingIn}
                        onClick={() => void act(keyOf(item), () => owner ? saveToLibrary(item) : Promise.resolve(account.signIn()))}>{owner ? 'Add to my library' : 'Sign in to save'}</button>}
                  <a className={styles.galleryLink} target="_blank" rel="noreferrer" href={'https://www.chorono.com' + item.path}>View on Web ↗</a>
                </div>
              </article>
            })}
          </div>
          : !catalogError && <p role="status">{search ? 'No examples match your search.' : 'No published examples in this view.'}</p>}
        {pageCount > 1 && <nav className={`${styles.actions} ${styles.examplePagination}`} aria-label="Example pages">
          <button type="button" className="desktop-project-button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className={styles.status} aria-live="polite">Page {page} of {pageCount}</span>
          <button type="button" className="desktop-project-button" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Next</button>
        </nav>}
      </>}
  </section>
}
