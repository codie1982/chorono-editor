'use client'

import { useState, type ReactNode, type RefObject } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { HomeArticle, HomeRelease } from '@/lib/editor/home/feed'
import { compareSemanticVersions } from '@/lib/version'
import { useDesktopHomeFeed } from './useDesktopHomeFeed'
import styles from './DesktopHome.module.css'
import hub from './DesktopHub.module.css'
import { CloudSearch } from './search/CloudSearch'
import { HubGallery } from './HubGallery'
import { useHubAccount } from './useHubAccount'
import type { HubExample } from './desktopHub'
import { updateStatusText, type DesktopUpdateState } from './DesktopUpdates'

export type HomeEditorMode = 'graphics' | '3d' | 'texture'
const updateCategories = ['News', 'Guides', 'Blog', 'Versions'] as const
type Feed = typeof updateCategories[number]
const updateLimit = 3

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

/** Present the native project center and public updates. Cloud search is
 * available only with a desktop bridge and starts fresh on account change.
 * Local project navigation remains available without network. */
export function DesktopHome({ version, update, onCheckUpdates, busy, recent, detail, error, newProjectRef, onNewProject, onContinue, onOpenMode, onDismissProject, onOpenFolder, onOpenExample }: {
  version?: string
  update?: DesktopUpdateState
  onCheckUpdates?(): void
  busy: boolean
  recent: ReactNode
  detail?: ReactNode
  error?: string | null
  newProjectRef: RefObject<HTMLButtonElement>
  onNewProject(): void
  onContinue(): void
  onOpenMode?(mode: HomeEditorMode): void
  onDismissProject(): void
  onOpenFolder(): void
  onOpenExample(item: HubExample): Promise<boolean>
}) {
  const [feed, setFeed] = useState<Feed>('News')
  const [tab, setTab] = useState('Home')
  const [menu, setMenu] = useState(false)
  const account = useHubAccount()
  const updates = useDesktopHomeFeed()
  const installed = version?.replace(/^v/i, '')
  const updateStatus = updates.checked
    ? update && update.phase !== 'disabled' ? updateStatusText(update) : releaseStatus(updates.failed ? null : updates.feed?.stable, installed)
    : null
  const articles = feed === 'News' ? updates.feed?.news : feed === 'Guides' ? updates.feed?.guides : updates.feed?.blog
  const openTab = (next: string) => { setTab(next); onDismissProject() }

  return <section aria-label="Chorono Home" className={`${styles.page} ${hub.home}`} onKeyDown={event => {
    event.stopPropagation()
    if (event.key === 'Escape') setMenu(false)
  }}>
    <header className={hub.topbar}>
      <nav className={`desktop-workspaces ${hub.navigation}`} aria-label="Project center">
        {['Home', 'My library', 'Recent projects', ...(account.api ? ['Cloud search'] : [])].map(item =>
          <button type="button" key={item} aria-pressed={tab === item} onClick={() => openTab(item)}>{item}</button>)}
      </nav>
      <div className={hub.actions}>
        <button className="desktop-project-button" type="button" onClick={onContinue} disabled={busy}>Open editor <WelcomeIcon name="arrow" size={17} /></button>
        <button className="desktop-project-button" type="button" onClick={onOpenFolder} disabled={busy}><WelcomeIcon name="folder" size={17} /> Open folder…</button>
        <div className={hub.menu}>
          <button ref={newProjectRef} className="desktop-project-submit desktop-primary" type="button" aria-expanded={menu} onClick={() => setMenu(!menu)} disabled={busy}>
            New Project <WelcomeIcon name="chevron" size={15} />
          </button>
          {menu && <div className={hub.dropdown} role="group" aria-label="New Project workspaces">
            {workspaces.map(item => <button type="button" key={item.mode} disabled={busy} onClick={() => {
              setMenu(false)
              if (item.mode === 'graphics' || !onOpenMode) onNewProject()
              else onOpenMode(item.mode)
            }}><WelcomeIcon name={item.icon} size={18} /> {item.name}</button>)}
          </div>}
        </div>
        {account.api && (account.profile
          ? <button className="desktop-project-button" type="button" title={account.profile.email} onClick={() => void account.signOut()}>Sign out</button>
          : <button className="desktop-project-button" type="button" disabled={account.signingIn} onClick={() => void account.signIn()}>
              {account.signingIn ? 'Continue in browser…' : 'Sign in'}
            </button>)}
      </div>
    </header>
    {account.error && <p role="status" className={hub.status}>{account.error}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {tab === 'Recent projects' ? <div className={hub.projectLayout} data-detail={detail ? 'true' : undefined}>{recent}{detail}</div>
      : tab === 'Cloud search' && account.api
        ? account.profile ? <CloudSearch key={account.profile.id} api={account.api} owner={account.profile.id} />
          : <section className={hub.gallery}><h2>Cloud search</h2>
            <p className={hub.status}>Sign in to find your cloud projects and assets.</p>
            <button type="button" className="desktop-project-button" disabled={account.signingIn} onClick={() => void account.signIn()}>
              {account.signingIn ? 'Continue in browser…' : 'Sign in to search'}</button>
          </section>
        : <HubGallery library={tab === 'My library'} onOpen={onOpenExample} />}
    {tab === 'Home' && <section className={hub.updates} aria-labelledby="home-editor-news">
      <h2 id="home-editor-news">Latest updates</h2>
      <div className="desktop-viewport-switch" role="group" aria-label="Update category">
        {updateCategories.map(category =>
          <button type="button" key={category} aria-pressed={feed === category} onClick={() => setFeed(category)}>{category}</button>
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
