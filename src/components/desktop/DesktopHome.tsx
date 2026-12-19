'use client'

import { useEffect, useRef, useState, type ComponentProps, type MutableRefObject, type ReactNode, type RefObject } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { HomeArticle, HomeRelease } from '@/lib/editor/home/feed'
import { compareSemanticVersions } from '@/lib/version'
import { useHomeNavigation } from './useHomeNavigation'
import { useDesktopHomeFeed } from './useDesktopHomeFeed'
import styles from './DesktopHome.module.css'
import hub from './DesktopHub.module.css'
import { CloudSearch } from './search/CloudSearch'
import { HubGallery } from './HubGallery'
import { useHubAccount } from './useHubAccount'
import { HubAccountChoice } from './HubAccountChoice'
import type { HubExample, ExampleCard } from './desktopHub'
import { updateStatusText, type DesktopUpdateState } from './DesktopUpdates'

import { useOpenDesktopSettings } from './settings/DesktopSettingsScope'
import { ExamplePreview, Featured, ProjectCard, SavedCard } from './HomeCards'
import { HomeCloud, CloudList } from './HomeCloud'
import { HomeDownloads } from './HubDownloads'
import type { DesktopProject } from './desktopProjects'
import { useHomeData, recentCards } from './homeData'
import ui from './HomeDashboard.module.css'

const privateTabs = ['Cloud storage', 'Favorites', 'Assets', 'My projects', 'My library']
export type HomeEditorMode = 'graphics' | '3d' | 'texture'
const updateCategories = ['News', 'Guides', 'Blog', 'Versions'] as const
type Feed = typeof updateCategories[number]
const updateLimit = 12

function updateUrl(href: string) {
  const url = new URL(href, 'https://www.chorono.com')
  url.searchParams.set('utm_source', 'chorono_editor')
  return url.href
}

const workspaces = [
  { mode: 'texture', name: 'Image Editor', icon: 'image', description: 'Paint textures, sprites and layered images.' },
  { mode: 'graphics', name: '2D Graphics & Animation', icon: 'layers', description: 'Design and animate a 2D scene.' },
  { mode: '3d', name: '3D Modeling & Animation', icon: 'box', description: 'Build, shade and render 3D scenes.' },
] as const

/** Present the native project center, published notices and the platform update check. Navigation remains available without network. */
export function DesktopHome({ local, homeTab, onSelectProject, onPublicExample, version, update, onCheckUpdates, busy, recent, detail, error, newProjectRef, onNewProject, onContinue, onResume, onDismissProject, onCloseProject, onOpenFolder, onOpenExample }: {
  homeTab: MutableRefObject<string>
  local: DesktopProject[]
  onSelectProject(key: string): void
  onPublicExample(item: HubExample): Promise<boolean>
  version?: string
  update?: DesktopUpdateState
  onCheckUpdates?(): void
  busy: boolean
  recent: ReactNode
  detail?: ReactNode
  error?: string | null
  newProjectRef: RefObject<HTMLButtonElement>
  onNewProject(mode: HomeEditorMode): void
  onContinue(): void
  onResume?(): void
  onOpenMode?(mode: HomeEditorMode): void
  onDismissProject(): void
  onCloseProject?(): void
  onOpenFolder(): void
  onOpenExample(item: HubExample): Promise<boolean>
}) {
  const [feed, setFeed] = useState<Feed>('News')
  const [tab, setTab] = useState(homeTab.current)
  const [menu, setMenu] = useState(false)
  const account = useHubAccount()
  const updates = useDesktopHomeFeed()
  const installed = version?.replace(/^v/i, '')
  const updateStatus = updates.checked
    ? update && update.phase !== 'disabled' ? updateStatusText(update) : releaseStatus(updates.failed ? null : updates.feed?.stable, installed)
    : null
  const articles = feed === 'News' ? updates.feed?.news : feed === 'Guides' ? updates.feed?.guides : updates.feed?.blog
  const data = useHomeData(account.profile?.id)
  const [preview, setPreview] = useState<ExampleCard>()
  const [projectId, setProjectId] = useState<string>()
  const settings = useOpenDesktopSettings()
  const dropdown = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const owner = account.profile?.id
  const previousOwner = useRef(owner)
  const profile = account.profile
  const person = profile?.displayName?.trim() || profile?.email?.split('@')[0]
  const userName = person || (account.checking ? 'Checking account…' : profile ? 'Chorono account' : 'Guest')
  const recentItems = recentCards(local, data.data)
  const library = data.data?.library?.items
  const published = updates.feed?.releases?.find(item => item.version === updates.feed?.stable?.version)
    ?? updates.feed?.releases?.find(item => !item.preview)
  const latest = [...(updates.feed?.news ?? []), ...(updates.feed?.guides ?? []), ...(updates.feed?.blog ?? [])]
    .filter((item, index, list) => list.findIndex(row => row.url === item.url) === index).slice(0, 3)
  const navigation = useHomeNavigation(content, owner, { tab, feed, project: projectId }, !!preview, menu, entry => {
    setFeed(entry.feed as Feed)
    switchTab(entry.tab, entry.project)
  })
  const showPreview = (item: ExampleCard) => {
    navigation.remember(item.collection + '/' + item.slug)
    setPreview(item)
    content.current?.scrollTo(0, 0)
  }
  const openTab = (next: string, project?: string) => {
    if (next === 'Home') navigation.clear()
    else if (next !== tab || project !== projectId) {
      if (!preview) navigation.remember()
      navigation.gallery.current = undefined
    }
    switchTab(next, project)
  }
  function switchTab(next: string, project?: string) {
    setMenu(false)
    setPreview(undefined)
    homeTab.current = next
    setTab(next)
    setProjectId(project)
    onDismissProject()
    content.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    if (account.checking) return
    const switched = previousOwner.current && previousOwner.current !== owner
    if (previousOwner.current !== owner) setPreview(undefined)
    previousOwner.current = owner
    if (owner && !switched) return
    if (privateTabs.includes(tab)) { homeTab.current = 'Home'; setTab('Home'); setProjectId(undefined) }
  }, [owner, account.checking, tab, homeTab])
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => {
      if (!dropdown.current?.contains(event.target as Node)) setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  const showFiles = (id?: string) => openTab('Assets', id)
  const showNews = (category: Feed) => { openTab('News & guides'); setFeed(category) }
  const home = tab === 'Home'
  const nav = (to: string, icon: ComponentProps<typeof WelcomeIcon>['name'], label = to) =>
    <button type="button" aria-pressed={tab === to} onClick={() => openTab(to)}>
      <WelcomeIcon name={icon} size={17} />{label}
    </button>
  const heading = home ? person ? 'Welcome back, ' + person.split(/\s+/)[0] : 'Welcome to Chorono' : tab
  return <section aria-label="Chorono Home" className={ui.page} onKeyDown={event => {
    event.stopPropagation()
    if (event.key !== 'Escape') return
    if (menu) { setMenu(false); newProjectRef.current?.focus() }
    else if (preview) navigation.back()
  }}>
    <aside className={ui.sidebar}>
      <div className={ui.account}>
        <span>{profile ? userName.slice(0, 2).toUpperCase() : <WelcomeIcon name="user" size={18} />}</span>
        <div><strong>{userName}</strong><small>{profile?.email || 'Local workspace'}</small></div>
      </div>
      <nav aria-label="Project center">
        <h2>Workspace</h2>
        {nav('Home', owner ? 'mosaic' : 'home', owner ? 'Dashboard' : 'Home')}
        {nav('Recent projects', 'history')}
        {account.api && nav('Cloud search', 'search')}
        {owner && <>
          {nav('My projects', 'folder')}
          {nav('My library', 'assets')}
          {nav('Favorites', 'spark')}
          {nav('Cloud storage', 'layers')}
        </>}
        <h2>Explore</h2>
        {nav('Examples', 'grid')}
        {nav('News & guides', 'file')}
      </nav>
      <footer>
        {onResume && <button onClick={onResume} disabled={busy}><WelcomeIcon name="history" size={16} />Resume last session</button>}
        <button onClick={onContinue} disabled={busy}><WelcomeIcon name="viewport" size={16} />Open editor</button>
        {settings && <button onClick={() => settings()}><WelcomeIcon name="settings" size={16} />Settings</button>}
        {account.api && !account.checking && <div className={ui.sessionActions}>
          <HubAccountChoice account={account} />
          {!account.signingIn && (owner
            ? <button onClick={() => { openTab('Home'); void account.signOut() }}><WelcomeIcon name="arrow" size={16} />Sign out</button>
            : <button className={ui.primary} onClick={() => void account.signIn()}>
              <WelcomeIcon name="arrow" size={16} />Sign in</button>)}
        </div>}
      </footer>
    </aside>
    <div ref={content} className={ui.scroll}><div className={ui.content}>
      {!home && !preview && <nav className={ui.trail} aria-label="Page path">
        <button type="button" onClick={navigation.back} aria-label="Back" title="Back (Alt + ←)">
          <WelcomeIcon name="arrow" size={16} />
        </button>
        <button type="button" onClick={() => openTab('Home')}>Home</button>
        <span aria-hidden="true">›</span>
        {tab === 'News & guides' ? <>
          <button type="button" onClick={() => setFeed('News')}>{tab}</button>
          <span aria-hidden="true">›</span><span aria-current="page">{feed}</span>
        </> : <span aria-current="page">{tab}</span>}
      </nav>}
      <header className={ui.top}>
        <h1 title={heading}>{heading}</h1>
        <div className={ui.actions}>
          {owner && <button aria-label="Refresh cloud data" title="Refresh cloud data" disabled={data.loading} onClick={data.refresh}><WelcomeIcon name="refresh" size={16} /></button>}
          {onCloseProject && <button type="button" onClick={onCloseProject} disabled={busy}>
            <WelcomeIcon name="close" size={16} />Close Project</button>}
          <button type="button" onClick={onOpenFolder} disabled={busy}><WelcomeIcon name="folder" size={17} />Open folder…</button>
          <div ref={dropdown} className={hub.menu} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false)
          }} onKeyDown={event => {
            if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
            event.preventDefault()
            const direction = event.key === 'ArrowDown' ? 1 : -1
            setMenu(true)
            requestAnimationFrame(() => {
              const buttons = Array.from(dropdown.current?.querySelectorAll<HTMLButtonElement>('[role=group] button') ?? [])
              const index = buttons.findIndex(button => button === document.activeElement)
              buttons[index < 0 ? direction === 1 ? 0 : buttons.length - 1 : (index + direction + buttons.length) % buttons.length]?.focus()
            })
          }}>
            <button ref={newProjectRef} className={ui.primary} type="button" aria-expanded={menu} onClick={() => setMenu(!menu)} disabled={busy}>
              <WelcomeIcon name="plus" size={16} />New Project <WelcomeIcon name="chevron" size={14} />
            </button>
            {menu && <div className={hub.dropdown} role="group" aria-label="New Project workspaces">
              {workspaces.map(item => <button type="button" key={item.mode} disabled={busy} onClick={() => {
                setMenu(false)
                onNewProject(item.mode)
              }}><WelcomeIcon name={item.icon} size={18} /> {item.name}</button>)}
            </div>}
          </div>
        </div>
      </header>
      {account.error && <p role="status" className={hub.status}>{account.error}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {preview ? <ExamplePreview key={owner || 'guest'} item={preview} signedIn={!!owner} open={onPublicExample}
        signIn={() => void account.signIn()} back={navigation.back} saved={data.refresh} />
      : <>
        {tab === 'Cloud search' && account.api && (owner
          ? <CloudSearch api={account.api} key={owner} owner={owner} />
          : <button type="button" className={ui.primary} disabled={account.checking || account.signingIn}
            onClick={() => void account.signIn()}>{account.signingIn ? 'Continue in browser…' : 'Sign in to search'}</button>)}
        {owner && (home || tab === 'Cloud storage') && <HomeCloud {...data} open={openTab} detail={!home} />}
        {owner && (home || tab === 'Cloud storage' || tab === 'Assets') && <HomeDownloads key={owner} owner={owner} local={local} />}
        {owner && ['My projects', 'Assets', 'Favorites'].includes(tab) && <CloudList owner={owner}
          key={owner + tab + projectId} tab={tab} projectId={projectId} showFiles={showFiles} />}
        {home && !profile && !account.checking && <>
          <div className={ui.guest}>
            <section className={ui.release}>
              <small>{published ? 'Release notes' : 'Installed version'}</small>
              <h2>Chorono Editor {published?.version || installed}</h2>
              <p>{published?.notes || 'Create images, animate 2D scenes and build 3D models in one project.'}</p>
              <button onClick={() => showNews('Versions')}>See what’s new →</button>
            </section>
            <section className={ui.news}>
              <div className={ui.sectionHead}><h2>News &amp; guides</h2><button onClick={() => showNews('News')}>View all →</button></div>
              {latest.map((story, index) => <a key={story.url} href={updateUrl(story.url)} target="_blank" rel="noreferrer">
                <span><WelcomeIcon name={(['spark','layers','box'] as const)[index]} size={22} /></span>
                <strong>{story.title}</strong><WelcomeIcon name="chevron" size={14} />
              </a>)}
              {!latest.length && <p role="status">{updates.loading ? 'Loading updates…' : 'No news available.'}
                {!updates.loading && <button onClick={updates.refresh}> Try again</button>}</p>}
            </section>
          </div>
          <div className={ui.sectionHead}><h2>Featured examples</h2><button onClick={() => openTab('Examples')}>All examples →</button></div>
          <Featured select={showPreview} />
        </>}
        {home && <>
          <div className={ui.sectionHead}><h2>Recent projects</h2><button onClick={() => openTab('Recent projects')}>View all →</button></div>
          {recentItems.length ? <div className={owner ? ui.grid : ui.row}>
            {recentItems.slice(0, owner ? 4 : 3).map(card => <ProjectCard item={card} key={card.local?.key ?? card.cloud?.projectId}
              compact={!owner} select={key => { openTab('Recent projects'); onSelectProject(key) }} files={showFiles} locate={onOpenFolder} />)}
          </div> : <p className={ui.note}>Projects you create or open will appear here.</p>}
          {owner && <>
            <div className={ui.sectionHead}><h2>Saved examples</h2><button onClick={() => openTab('My library')}>My library →</button></div>
            {library?.length ? <div className={ui.row}>{library.map(item =>
              <SavedCard key={[owner, item.collection, item.slug, item.variant].join('/')} item={item} open={onOpenExample} browse={() => openTab('My library')} />)}
            </div> : <p className={ui.note}>{data.loading ? 'Loading library…' : library ? 'No saved examples yet.' : 'Library unavailable.'}</p>}
          </>}
        </>}
        {tab === 'Recent projects' && <div className={hub.projectLayout} data-detail={detail ? 'true' : undefined}>{recent}{detail}</div>}
        {(tab === 'Examples' || tab === 'My library' && owner) && <HubGallery key={owner || 'guest'} library={tab === 'My library'}
          onOpen={onOpenExample} onSaved={data.refresh} onPreview={showPreview} position={navigation.gallery} />}
        {tab === 'News & guides' && <section className={hub.updates} aria-labelledby="home-editor-news">
      <h2 id="home-editor-news">Latest updates</h2>
      <div className="desktop-viewport-switch" role="group" aria-label="Update category">
        {updateCategories.map(category =>
          <button type="button" key={category} aria-pressed={feed === category} onClick={() => { if (category !== feed) { navigation.remember(); setFeed(category) } }}>{category}</button>
        )}
      </div>
      {updates.loading && !updates.feed ? <p className={styles.empty} role="status">Loading published updates…</p>
        : feed === 'Versions' ? <ReleaseList releases={updates.feed?.releases} installed={installed} />
        : <ArticleList articles={articles} />}
      <div className={`${hub.actions} ${hub.updateActions}`}>
        <button className="desktop-project-button" type="button" disabled={busy || updates.loading || update?.phase === 'checking'} onClick={() => {
          setFeed('Versions')
          updates.refresh()
          onCheckUpdates?.()
        }}><WelcomeIcon name="refresh" size={17} /> Check for updates</button>
        <a className={hub.galleryLink} href={updateUrl(feed === 'Versions' ? '/docs/troubleshooting' : '/blog')} target="_blank" rel="noreferrer">
          {feed === 'Versions' ? 'Browse release notes' : 'Read more on the blog'} <span aria-hidden="true">↗</span>
        </a>
      </div>
      {updateStatus && <p role="status">{updateStatus}</p>}
    </section>}
      </>}
    </div></div>
  </section>
}

/** Compare only available CMS metadata for this platform. Archived GitHub
 * tags remain visible in the history without being offered as installable. */
function releaseStatus(stable: { status: 'ready' | 'unavailable'; version: string | null } | null | undefined,
  installed: string | undefined): string {
  if (!stable || stable.status === 'unavailable') return 'Could not check for updates. Try again later.'
  if (!stable.version) return 'No stable package is currently published for this platform.'
  if (installed && compareSemanticVersions(stable.version, installed) <= 0) return 'No newer stable release is available.'
  return `Chorono Editor v${stable.version} is available for this platform.`
}

/** Display public versions, separately marking the installed editor build. */
function ReleaseList({ releases, installed }: { releases?: readonly HomeRelease[] | null; installed?: string }) {
  if (!releases?.length) return <p className={styles.empty}>{releases ? 'No published releases.' : 'Release history is temporarily unavailable.'}</p>
  return <ul className={styles.feedRows}>{releases.slice(0, updateLimit).map(item =>
    <li key={item.version} className={styles.release}>
      <div className={styles.feedLink}>
        <WelcomeIcon name="layers" size={16} /><strong>v{item.version}</strong>
        <span className={styles.channel} data-preview={item.preview}>{item.preview ? 'Preview' : 'Stable'}</span>
        {installed === item.version && <span className={styles.feedMeta}>Installed</span>}
        {item.url && <a className={styles.feedMeta} href={updateUrl(item.url)} target="_blank" rel="noreferrer" aria-label={`Release notes for v${item.version}`}>Release notes ↗</a>}
      </div>
      {item.notes && <p>{item.notes}</p>}
    </li>)}</ul>
}

/** Link to published articles using the system browser in Electron. */
function ArticleList({ articles }: { articles?: readonly HomeArticle[] | null }) {
  if (!articles?.length) return <p className={styles.empty}>{articles ? 'No items have been published.' : 'This feed is temporarily unavailable.'}</p>
  return <ul className={styles.feedRows}>{articles.slice(0, updateLimit).map(item =>
    <li key={item.url}><a className={styles.feedLink} href={updateUrl(item.url)} target="_blank" rel="noreferrer">
      <WelcomeIcon name="file" size={16} /><strong>{item.title}</strong><span className={styles.feedMeta} aria-hidden="true">↗</span>
    </a></li>)}</ul>
}
