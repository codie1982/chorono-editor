'use client'

import { useEffect, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { type ExampleCard, type HubExample, type LibraryExample } from './desktopHub'
import { useHubAccount } from './useHubAccount'
import styles from './DesktopHub.module.css'

const keyOf = (item: { collection: string; slug: string }) => item.collection + '/' + item.slug
const filters = ['All', 'Animation', 'Interactive', 'Game'] as const
type Filter = typeof filters[number]

/** Show published samples and the signed-in user's saved example variants. */
export function HubGallery({ library, onOpen }: { library: boolean; onOpen(item: HubExample): Promise<boolean> }) {
  const account = useHubAccount()
  const { api } = account
  const owner = account.profile?.id
  const [examples, setExamples] = useState<ExampleCard[]>([])
  const [saved, setSaved] = useState<LibraryExample[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('All')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (!api) { setLoading(false); return }
    let current = true
    void (async () => {
      const all: ExampleCard[] = []
      for (let page = 1; page <= 8; page++) {
        const result = await api.examples(page)
        all.push(...result.items)
        if (!result.more || !current) break
      }
      if (current) setExamples(all)
    })().catch(() => { if (current) setMessage('The example catalog is temporarily unavailable.') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [api])
  useEffect(() => {
    setSaved([])
    if (!api || !owner) return
    let current = true
    void (async () => {
      const items: LibraryExample[] = []
      for (let page = 1; page <= 10 && current; page++) {
        const result = await api.library(page)
        items.push(...result.items)
        if (!result.more) break
      }
      if (current) setSaved(items)
    })().catch(() => { if (current) setMessage('The library is temporarily unavailable.') })
    return () => { current = false }
  }, [api, owner])
  const search = query.toLowerCase().trim()
  const matches = (title: string) => title.toLowerCase().includes(search)
  const group = (item: ExampleCard) => item.kind === 'game' || /game|valley-gate/.test(item.collection + item.slug) ? 'Game'
    : /interact/.test(item.collection + item.slug) ? 'Interactive' : 'Animation'
  const visible = examples.filter(item => (filter === 'All' || group(item) === filter) && matches(item.title))
  async function act(key: string, step: () => Promise<unknown>) {
    try { setMessage(''); setBusy(key); await step() }
    catch (error) { setMessage((error as Error).message) }
    finally { setBusy('') }
  }
  async function importExample(item: ExampleCard) {
    if (!api) return
    if (!owner) { await account.signIn(); return }
    const detail = await api.example(item.collection, item.slug)
    const variant = detail.variants.find(entry => entry.key === 'default') ?? detail.variants[0]
    if (!variant) throw new Error('This example can be opened on the Web.')
    const result = await api.saveExample({ collection: item.collection, slug: item.slug, variant: variant.key })
    setSaved(list => [...list.filter(entry => !(keyOf(entry) === keyOf(result) && entry.variant === result.variant)), result])
    setMessage('Added to your library.')
  }
  return <section className={styles.gallery} aria-labelledby="hub-gallery-title">
    <div className={styles.galleryHeading}>
      <h2 id="hub-gallery-title">{library ? 'My library' : 'Chorono Web Examples'}</h2>
      <label className={`desktop-project-filter ${styles.search}`}><span className={styles.sr}>Search {library ? 'library' : 'examples'}</span>
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={library ? 'Search library…' : 'Search examples…'} />
      </label>
      {!library && <a className={styles.galleryLink} href="https://www.chorono.com/animations" target="_blank" rel="noreferrer">All examples ↗</a>}
    </div>
    {message && <p role="status" className={styles.status}>{message}</p>}
    {library ? !owner ? <button className="desktop-project-button" type="button" onClick={() => void account.signIn()}>Sign in to open your library</button>
      : <ul className={styles.libraryRows}>{saved.filter(item => matches(item.title)).map(item =>
        <li key={keyOf(item) + '/' + item.variant}><strong>{item.title}</strong><small>{item.variant}</small>
          <button className="desktop-project-button" disabled={!!busy} type="button" onClick={() => void act(keyOf(item), () => onOpen(item))}>Open in Editor</button></li>)}
        {!saved.filter(item => matches(item.title)).length && <li>No saved examples match this view.</li>}
      </ul>
      : <>
        <div className="desktop-viewport-switch" role="group" aria-label="Example types">{filters.map(item =>
          <button type="button" key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}</div>
        {loading ? <p role="status">Loading published examples…</p>
          : <div className={styles.cards}>
            {visible.slice(0, search ? 12 : 3).map(item => {
              const savedItem = saved.find(entry => keyOf(entry) === keyOf(item))
              return <article className="desktop-surface" key={keyOf(item)}>
                {/* The main process restricts artwork to official Chorono origins. */}
                {item.cover ? <img src={item.cover} alt="" width={480} height={270} />
                  : <div aria-hidden="true" className={styles.placeholder}><WelcomeIcon name="image" size={38} /></div>}
                <h3>{item.title}</h3><p>{item.importable ? 'Editable project' : 'Browser demo'} · {group(item)}</p>
                {savedItem ? <button className="desktop-project-button" type="button" disabled={!!busy} onClick={() => void act(keyOf(item), () => onOpen(savedItem))}>In my library</button>
                  : item.importable ? <button className="desktop-project-button" type="button" disabled={!!busy} onClick={() => void act(keyOf(item), () => importExample(item))}>Add to my library</button>
                    : <a className={styles.galleryLink} target="_blank" rel="noreferrer" href={'https://www.chorono.com' + item.path}>View on Web ↗</a>}
              </article>
            })}
            {!visible.length && <p>No examples match this view.</p>}
          </div>}
      </>}
  </section>
}
