'use client'

import { useEffect, useState } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { desktopHub, type ExampleCard, type HubExample, type LibraryExample } from './desktopHub'
import { desktopProjects } from './desktopProjects'
import { useSavedViewportPreview } from './viewportPreviews'
import type { RecentCard } from './homeData'
import styles from './HomeDashboard.module.css'

/** Keep a placeholder while a remote cover downloads or cannot be decoded.
 * Changing the source mounts a fresh image so a late response cannot win. */
function Artwork({ url, size }: { url?: string; size: number }) {
  const [loaded, setLoaded] = useState(false)
  return <span className={styles.cover}>
    {!loaded && <WelcomeIcon name="image" size={size} />}
    {url && <img src={url} alt="" decoding="async" style={{ opacity: loaded ? 1 : 0 }}
      onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />}
  </span>
}

/** Read a visible recent cover through the existing picker authorization.
 * Inspecting metadata never activates a folder or changes the recovery ID. */
export function ProjectCard({ item, select, files, locate, compact }: {
  item: RecentCard; select(key: string): void; files(id: string): void; locate(): void; compact: boolean
}) {
  const { local, cloud } = item
  const key = local?.available ? local.key : undefined
  const [preview, setPreview] = useState<{ key: string; path?: string }>()
  useEffect(() => {
    if (!key) return
    let active = true
    void desktopProjects()?.inspectRecent(key).then(data => {
      const scenes = [...data['2d'], ...data['3d']]
      const path = scenes.find(scene => scene.active && scene.preview)?.preview ?? scenes.find(scene => scene.preview)?.preview
      if (active) setPreview({ key, path })
    }).catch(() => {})
    return () => { active = false }
  }, [key, item.date])
  const { ref, url } = useSavedViewportPreview(key, preview?.key === key ? preview?.path : undefined, true)
  const icon = cloud?.modes?.includes('3d') ? 'box' : cloud?.modes?.includes('image') ? 'image' : local ? 'viewport' : 'folder'
  const status = local ? cloud ? 'Local + cloud' : 'Local' : 'Cloud'
  const date = new Date(item.date)
  return <button className={compact ? styles.compact : styles.card} title={local?.folder ?? 'View cloud files'}
    onClick={() => local ? local.available ? select(local.key) : locate() : cloud && files(cloud.projectId)}>
    <span ref={ref} className={styles.cover}>{url ? <img src={url} alt="" /> : <WelcomeIcon name={icon} size={32} />}</span>
    <span className={styles.caption}><strong>{local?.name ?? cloud?.name}</strong>
      <small>{local && !local.available ? 'Locate folder…' : status + (Number.isFinite(+date)
        ? ' · ' + (local ? 'Opened ' : 'Updated ') + date.toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : '')}</small></span>
    {cloud?.favorite && <span className={styles.star} aria-label="Favorite">★</span>}
  </button>
}

/** Request exactly one four-card catalog page. A full catalog load belongs
 * to the separate Examples view, not the guest start screen. */
export function Featured({ select }: { select(card: ExampleCard): void }) {
  const [cards, setCards] = useState<ExampleCard[] | null>()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let active = true
    const api = desktopHub()
    if (!api) return setCards(null)
    setCards(undefined)
    void api.featured().then(page => { if (active) setCards(page.items.slice(0, 4)) },
      () => { if (active) setCards(null) })
    return () => { active = false }
  }, [tick])
  if (!cards) return <p role="status" className={styles.note}>{cards === null ?
    <>Examples unavailable. <button onClick={() => setTick(n => n + 1)}>Try again</button></> : 'Loading examples…'}</p>
  if (!cards.length) return <p className={styles.note}>No published examples yet.</p>
  return <div className={styles.grid}>{cards.map(item =>
    <button className={styles.card} key={item.collection + '/' + item.slug} data-home-card={item.collection + '/' + item.slug} onClick={() => select(item)}>
      <Artwork key={item.cover} url={item.cover} size={34} />
      <span className={styles.caption}><strong>{item.title}</strong><small>{item.format || item.kind || item.collection}</small></span>
    </button>)}</div>
}

/** Request a public cover only for the three visible saved entries. Always
 * pass the original private project ID when reopening a library copy. */
export function SavedCard({ item, open, browse }: {
  item: LibraryExample; open(item: HubExample): Promise<boolean>; browse(): void
}) {
  const [cover, setCover] = useState<string>()
  useEffect(() => {
    let active = true
    void desktopHub()?.example(item.collection, item.slug).then(value => { if (active) setCover(value.cover) }).catch(() => {})
    return () => { active = false }
  }, [item.collection, item.slug])
  return <button className={styles.compact} onClick={() => item.projectId || item.importable ? void open(item) : browse()}>
    <Artwork key={cover} url={cover} size={26} />
    <span className={styles.caption}><strong>{item.title}</strong><small>{item.variant}</small></span>
    <WelcomeIcon name="save" size={15} />
  </button>
}

/** Keep preview, opening an original and saving a copy separate and explicit.
 * The selected variant is validated again by the native catalog. */
export function ExamplePreview({ item, signedIn, open, saved, back, signIn }: {
  item: ExampleCard; signedIn: boolean; open(item: HubExample): Promise<boolean>; saved(): void; back(): void; signIn(): void
}) {
  const [choices, setChoices] = useState<{ key: string; label: string }[]>()
  const [variant, setVariant] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const api = desktopHub()
  useEffect(() => {
    let active = true
    if (!item.importable) return setChoices([])
    void api?.example(item.collection, item.slug).then(data => {
      if (!active) return
      setChoices(data.variants)
      setVariant(data.variants.find(v => v.key === 'default')?.key ?? data.variants[0]?.key ?? '')
    }, () => { if (active) setMessage('Example source unavailable.') })
    return () => { active = false }
  }, [api, item])
  async function run(save: boolean) {
    if (!variant || busy || !api) return
    setBusy(true)
    try {
      const value = { collection: item.collection, slug: item.slug, variant }
      if (save) { await api.saveExample(value); saved(); setMessage('Saved to My library.') }
      else await open(value)
    } catch { setMessage('Could not load this variant. Try again.') }
    finally { setBusy(false) }
  }
  return <section className={styles.example}>
    <button onClick={back}>← Back</button>
    {item.cover && <img src={item.cover} alt="" />}
    <h2>{item.title}</h2><p>{item.description}</p>
    {choices?.length ? <div>
      <select aria-label="Example variant" value={variant} disabled={busy} onChange={event => { setVariant(event.target.value); setMessage('') }}>
        {choices.map(choice => <option value={choice.key} key={choice.key}>{choice.label}</option>)}
      </select>
      <button className="desktop-project-button desktop-primary" disabled={busy} onClick={() => void run(false)}>Open in Editor</button>
      <button className="desktop-project-button" disabled={busy} onClick={() => signedIn ? void run(true) : signIn()}>
        {signedIn ? 'Add to my library' : 'Sign in to save'}</button>
    </div> : !choices && !message && <p role="status">Loading variants…</p>}
    <a href={'https://www.chorono.com' + item.path} target="_blank" rel="noreferrer">View on Web ↗</a>
    {message && <p role="status">{message}</p>}
  </section>
}
