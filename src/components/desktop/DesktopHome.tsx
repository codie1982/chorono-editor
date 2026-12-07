'use client'

import { useState, type ReactNode, type RefObject } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import styles from './DesktopHome.module.css'

export type HomeEditorMode = 'graphics' | '3d' | 'texture'
type AccountPanel = 'account' | 'library'
type Feed = 'Versions' | 'News' | 'Blog'

const workspaces = [
  { mode: 'texture', name: 'Image Editor', icon: 'image', description: 'Paint textures, sprites and layered images.' },
  { mode: 'graphics', name: '2D Graphics & Animation', icon: 'layers', description: 'Design and animate a 2D scene.' },
  { mode: '3d', name: '3D Modeling & Animation', icon: 'box', description: 'Build, shade and render 3D scenes.' },
] as const

const versions = [
  { number: '0.6.0', channel: 'Stable', description: 'Three creative workspaces with shared project assets.' },
  { number: '0.7.0-beta.1', channel: 'Preview', description: 'An example preview entry in the release catalog.' },
] as const

const posts = {
  News: [
    { title: 'A unified place to start', category: 'Workspace', date: '2026-12-05', dateLabel: 'Dec 5',
      detail: 'Image, 2D and 3D workspaces have their own starting pages. Each keeps its settings and recent content in one place.' },
    { title: 'The UV and texture workflow', category: '3D tools', date: '2026-12-04', dateLabel: 'Dec 4',
      detail: 'Preview an embedded image in UV Layout, then edit a project copy in the Image Editor.' },
  ],
  Blog: [
    { title: 'Choose the right canvas for motion', category: 'Tutorial', date: '2026-12-03', dateLabel: 'Dec 3',
      detail: 'Set the scene dimensions and frame rate first. Use the portrait preset for vertical motion and square for a feed post.' },
    { title: 'Frame a first 3D render', category: 'Quick start', date: '2026-12-02', dateLabel: 'Dec 2',
      detail: 'Set the angle in the viewport. In Render, use Add Camera from View to make that viewpoint the scene camera.' },
  ],
} as const

const library = [
  { id: 'motion', name: 'Motion Starter Kit', kind: '2D presets', icon: 'layers' },
  { id: 'materials', name: 'Studio Materials', kind: '3D materials', icon: 'box' },
  { id: 'sprites', name: 'Pixel Shapes', kind: 'Image assets', icon: 'image' },
] as const

/** Present native navigation and project actions around an in-memory demo catalog.
 * Account and library panels keep their sample state for this Home visit. */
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
  const [panel, setPanel] = useState<AccountPanel>()
  const [account, setAccount] = useState(false)
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set())
  const [feed, setFeed] = useState<Feed>('Versions')
  const [checked, setChecked] = useState(false)
  const installed = version?.replace(/^v/i, '')

  const togglePanel = (next: AccountPanel) => setPanel(current => current === next ? undefined : next)
  const toggleSaved = (id: string) => setSaved(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  return <section aria-label="Chorono Home" className={styles.page} onKeyDown={event => event.stopPropagation()}>
    <div className={styles.content}>
      <header className={styles.header}>
        <h1>Home</h1>
        <div className={styles.headerActions}>
          <button type="button" onClick={() => togglePanel('library')} aria-expanded={panel === 'library'} aria-controls={panel === 'library' ? 'home-library' : undefined}>
            <WelcomeIcon name="assets" size={17} /> My Library{saved.size > 0 && <span className={styles.count} aria-hidden="true">{saved.size}</span>}
          </button>
          <button type="button" onClick={() => togglePanel('account')} aria-expanded={panel === 'account'} aria-controls={panel === 'account' ? 'home-account' : undefined}>
            <WelcomeIcon name="user" size={17} /> {account ? 'My Account' : 'Sign in'}
          </button>
          <button type="button" className={styles.tertiary} disabled={busy} onClick={onContinue}>
            Open editor <WelcomeIcon name="arrow" size={17} />
          </button>
        </div>
      </header>

      {panel === 'account' && <section id="home-account" aria-label="Account" className={styles.accountPanel}>
        <div>
          <h2>{account ? 'Alex Morgan' : 'Demo account'}</h2>
          <p>{account ? 'Signed in to this local demo.' : 'Try the account experience without entering credentials.'}</p>
        </div>
        <button type="button" onClick={() => setAccount(!account)}>{account ? 'Sign out' : 'Sign in to demo account'}</button>
      </section>}
      {panel === 'library' && <section id="home-library" aria-label="My Library" className={styles.libraryPanel}>
        <div className={styles.sectionHeading}><h2>My Library</h2><span className={styles.badge}>Sample assets</span></div>
        <ul>{library.map(item => <li key={item.id}>
          <span className={styles.iconTile}><WelcomeIcon name={item.icon} size={18} /></span>
          <span><strong>{item.name}</strong><small>{item.kind}</small></span>
          <button type="button" aria-label={`${saved.has(item.id) ? 'Remove' : 'Save'} ${item.name}`} onClick={() => toggleSaved(item.id)}>
            {saved.has(item.id) ? 'Remove' : 'Save'}
          </button>
        </li>)}</ul>
      </section>}

      <section className={styles.hero} aria-label="Chorono Editor">
        <div className={styles.heroCopy}>
          {installed && <span className={styles.build}>Installed <strong>v{installed}</strong></span>}
          <h2>Chorono Editor</h2>
          <p>Image editing, 2D motion and 3D production in one project.</p>
          <div className={styles.heroActions}>
            <button ref={newProjectRef} className="desktop-primary" type="button" onClick={onNewProject} disabled={busy}>
              <WelcomeIcon name="plus" size={18} /> New Project…
            </button>
            <button type="button" onClick={() => {
              onDismissProject()
              setFeed('Versions')
              setChecked(true)
            }}><WelcomeIcon name="refresh" size={17} /> Check for Updates</button>
          </div>
          {checked && <p className={styles.checked} role="status">Sample version catalog checked.</p>}
        </div>
      </section>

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
            <div className={styles.sectionHeading}><h2>Updates</h2><span className={styles.badge}>Demo feed</span></div>
            <div className={styles.filters} role="group" aria-label="Update category">
              {(['Versions', 'News', 'Blog'] as const).map(category =>
                <button type="button" key={category} aria-pressed={feed === category} onClick={() => setFeed(category)}>{category}</button>)}
            </div>
            {feed === 'Versions' ? <ul className={styles.feedRows}>{versions.map(item =>
              <li key={item.number}><details>
                <summary><WelcomeIcon name="layers" size={16} /><strong>v{item.number}</strong>
                  <span className={styles.channel} data-preview={item.channel === 'Preview'}>{item.channel}</span>
                  <span className={styles.feedMeta}>{installed === item.number ? 'Installed' : 'Sample'}</span></summary>
                <p>{item.description}</p>
              </details></li>)}</ul>
              : <ul className={styles.feedRows}>{posts[feed].map(item =>
                <li key={item.title}><details>
                  <summary><WelcomeIcon name="file" size={16} />
                    <span><strong>{item.title}</strong><small>{item.category}</small></span>
                    <time className={styles.feedMeta} dateTime={item.date}>{item.dateLabel}</time></summary>
                  <p>{item.detail}</p>
                </details></li>)}</ul>}
          </section>}
        </div>
      </div>
    </div>
  </section>
}
