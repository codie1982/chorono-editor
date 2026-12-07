'use client'

import { useState, type ReactNode, type RefObject } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { HomeArticle, HomeRelease } from '@/lib/editor/home/feed'
import { compareSemanticVersions } from '@/lib/version'
import { useDesktopHomeFeed } from './useDesktopHomeFeed'
import styles from './DesktopHome.module.css'

export type HomeEditorMode = 'graphics' | '3d' | 'texture'
type Feed = 'Versions' | 'News' | 'Blog'

const workspaces = [
  { mode: 'texture', name: 'Image Editor', icon: 'image', description: 'Paint textures, sprites and layered images.' },
  { mode: 'graphics', name: '2D Graphics & Animation', icon: 'layers', description: 'Design and animate a 2D scene.' },
  { mode: '3d', name: '3D Modeling & Animation', icon: 'box', description: 'Build, shade and render 3D scenes.' },
] as const

const socialLinks = [
  {
    title: 'X', handle: '@chorono82', url: 'https://x.com/chorono82',
    icon: <path fill="currentColor" d="M18.901 1.153h3.68l-8.04 9.19L24 22.847h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.835L0 1.153h7.594l5.244 6.932zm-1.29 19.49h2.039L6.488 3.24H4.3z" />,
  },
  {
    title: 'YouTube', handle: '@chorono-z2y', url: 'https://www.youtube.com/@chorono-z2y',
    icon: <><rect x="1" y="4" width="22" height="16" rx="5" fill="#ff0033" /><path fill="#fff" d="M10 8.5v7l6-3.5z" /></>,
  },
  {
    title: 'Instagram', handle: '@choronoofficial', url: 'https://www.instagram.com/choronoofficial/',
    icon: <g fill="none" stroke="#ec91cb" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" />
    </g>,
  },
] as const

/** Present the native project center, published notices and a read-only check of
 * the current platform release. Navigation remains available without network. */
export function DesktopHome({ version, busy, recent, detail, error, newProjectRef, onNewProject, onContinue, onOpenMode, onDismissProject }: {
  version?: string
  busy: boolean
  recent: ReactNode
  detail?: ReactNode
  error?: string | null
  newProjectRef: RefObject<HTMLButtonElement>
  onNewProject(): void
  onContinue(): void
  onOpenMode?(mode: HomeEditorMode): void
  onDismissProject(): void
}) {
  const [feed, setFeed] = useState<Feed>('Versions')
  const updates = useDesktopHomeFeed()
  const installed = version?.replace(/^v/i, '')
  const updateStatus = updates.checked ? releaseStatus(updates.failed ? null : updates.feed?.stable, installed) : null
  const articles = feed === 'News' ? updates.feed?.news : updates.feed?.blog?.slice(0, 4)

  return <section aria-label="Chorono Home" className={styles.page} onKeyDown={event => event.stopPropagation()}>
    <div className={styles.content}>
      <header className={styles.header}>
        <h1>Chorono Editor</h1>
        <div className={styles.headerActions}>
          <nav aria-label="Chorono social media" className={styles.social}>
            {socialLinks.map(item => <a href={item.url} key={item.title} target="_blank" rel="noreferrer" aria-label={`${item.title} ${item.handle}`}>
              <svg className={styles.socialIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{item.icon}</svg>
              <span className={styles.socialAccount}>
                <span>{item.title}</span><span className={styles.socialHandle}>{item.handle}</span>
              </span>
            </a>)}
          </nav>
          <button type="button" className={styles.tertiary} disabled={busy} onClick={onContinue}>
            Open editor <WelcomeIcon name="arrow" size={17} />
          </button>
        </div>
      </header>

      <section className={styles.hero} aria-label="Chorono Editor" hidden>
        <div className={styles.heroCopy}>
          {installed && <span className={styles.build}>Installed <strong>v{installed}</strong></span>}
          <p>Image editing, 2D motion and 3D production in one project.</p>
        </div>
      </section>

      <div className={styles.projectActions} role="group" aria-label="Project actions">
        <button ref={newProjectRef} className="desktop-primary" type="button" onClick={onNewProject} disabled={busy}>
          <WelcomeIcon name="plus" size={18} /> New Project…
        </button>
        <button type="button" disabled={busy || updates.loading} onClick={() => {
          onDismissProject()
          setFeed('Versions')
          updates.refresh()
        }}><WelcomeIcon name="refresh" size={17} /> {updates.loading ? 'Checking…' : 'Check for Updates'}</button>
        {updateStatus && <p className={styles.checked} role="status">{updateStatus}</p>}
      </div>

      {onOpenMode && <section aria-label="Workspaces" className={styles.workspaces}>
        {workspaces.map(item => <button type="button" key={item.mode} disabled={busy}
          aria-label={`Open ${item.name}`} onClick={() => onOpenMode(item.mode)}>
          <span className={styles.iconTile}><WelcomeIcon name={item.icon} size={23} /></span>
          <span><strong>{item.name}</strong><small>{item.description}</small></span>
          <span className={styles.workspaceArrow}><WelcomeIcon name="chevron" size={15} /></span>
        </button>)}
      </section>}

      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.columns}>
        <div className={styles.panel}>{recent}</div>
        <div className={styles.panel}>
          {detail ?? <section aria-label="Updates" className={styles.feed}>
            <h2>Updates</h2>
            <div className={styles.filters} role="group" aria-label="Update category">
              {(['Versions', 'News', 'Blog'] as const).map(category =>
                <button type="button" key={category} aria-pressed={feed === category} onClick={() => setFeed(category)}>{category}</button>)}
            </div>
            {updates.loading && !updates.feed ? <p className={styles.empty} role="status">Loading published updates…</p>
              : feed === 'Versions' ? <ReleaseList releases={updates.feed?.releases} installed={installed} />
              : <ArticleList articles={articles} />}
          </section>}
        </div>
      </div>
    </div>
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
  return <ul className={styles.feedRows}>{releases.map(item =>
    <li key={item.version} className={styles.release}>
      <div className={styles.feedLink}>
        <WelcomeIcon name="layers" size={16} /><strong>v{item.version}</strong>
        <span className={styles.channel} data-preview={item.preview}>{item.preview ? 'Preview' : 'Stable'}</span>
        {installed === item.version && <span className={styles.feedMeta}>Installed</span>}
        {item.url && <a className={styles.feedMeta} href={item.url} target="_blank" rel="noreferrer" aria-label={`Release notes for v${item.version}`}>Release notes ↗</a>}
      </div>
      {item.notes && <p>{item.notes}</p>}
    </li>)}</ul>
}

/** Link to published articles using the system browser in Electron. */
function ArticleList({ articles }: { articles?: readonly HomeArticle[] | null }) {
  if (!articles?.length) return <p className={styles.empty}>{articles ? 'No items have been published.' : 'This feed is temporarily unavailable.'}</p>
  return <ul className={styles.feedRows}>{articles.map(item =>
    <li key={item.url}><a className={styles.feedLink} href={item.url} target="_blank" rel="noreferrer">
      <WelcomeIcon name="file" size={16} /><strong>{item.title}</strong><span className={styles.feedMeta} aria-hidden="true">↗</span>
    </a></li>)}</ul>
}
