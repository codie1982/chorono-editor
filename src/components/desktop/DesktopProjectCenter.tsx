'use client'

import type { DocumentKind } from './projectDocuments'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { COMPOSITION_PRESETS } from '@/lib/types'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import ContextMenu, { useContextMenu } from '@/components/ui/ContextMenu'
import { DesktopCreationPage } from './DesktopCreationPage'
import creation from './DesktopCreationPage.module.css'
import { DesktopHome, type HomeEditorMode } from './DesktopHome'
import styles from './DesktopHome.module.css'
import { DesktopViewportGallery, type ViewportGalleryProps } from './DesktopViewportGallery'
import { contextMenuAnchor, isContextKey, projectMenuItems } from './projectMenus'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { desktopProjects, type DesktopProject, type RecentProjectViewports } from './desktopProjects'
import type { ViewportKind } from './viewportPreviews'
import type { DesktopProjectController } from './useDesktopProjects'
import { ExampleCatalog } from './examples/ExampleCatalog'
import { desktopExamples } from './examples/desktopExamples'

const defaultCanvas = { width: 1920, height: 1080 }
const emptyImages = new Map<string, string>()

import type { DesktopUpdateState } from './DesktopUpdates'

const formats = [
  { id: 'youtube', label: 'Landscape' },
  { id: 'square', label: 'Square' },
  { id: 'story', label: 'Portrait' },
]

/** Desktop startup and Home share the same profile-backed project list,
 * native destination picker and existing composition presets. */
export function DesktopProjectCenter({ projects, copy, onClose, onCloseProject, onOpenBlank, onImport, legacyError, graphics, modeling, initialKind, onBrowseActive,
  onOpenMode, onResume, version, update, onCheckUpdates, creationMode = '2d', startInCreation = false }: {
  projects: DesktopProjectController; legacyError: string | null; copy: boolean; onClose(): void; onOpenBlank(): void; onImport(): void
  onResume?(): void
  onCloseProject?(): void
  initialKind: '2d' | '3d'; graphics: ViewportGalleryProps; modeling: ViewportGalleryProps; onBrowseActive(kind: ViewportKind): void
  onOpenMode?(mode: HomeEditorMode): void; version?: string; update?: DesktopUpdateState; onCheckUpdates?(): void; creationMode?: DocumentKind; startInCreation?: boolean
}) {
  const menu = useContextMenu()
  const homeTab = useRef('Home')
  const newProjectButton = useRef<HTMLButtonElement>(null)
  const [creating, setCreating] = useState<DocumentKind>()
  const [target, setTarget] = useState<DesktopProject>()
  const [kind, setKind] = useState(initialKind)
  const [selectedKey, setSelectedKey] = useState<string>()
  const [showExamples, setShowExamples] = useState(false)
  const [overview, setOverview] = useState<{ key: string; viewports?: RecentProjectViewports; error?: string }>()
  const selected = !copy ? projects.recent.find(project => project.key === selectedKey) : undefined
  const live = !!selected && selected.key === projects.project?.key
  const lookup = selected?.available && !live ? selected.key : undefined
  const saved = overview?.key === lookup ? overview : undefined
  const active2D = graphics.scenes.find(scene => scene.active)
  const liveGallery = kind === '2d' ? graphics : modeling
  const error = projects.error || legacyError

  useEffect(() => {
    const api = desktopProjects()
    if (!api || !lookup) return
    let current = true
    setOverview(undefined)
    const timer = window.setTimeout(() => {
      void api.inspectRecent(lookup).then(
        viewports => { if (current) setOverview({ key: lookup, viewports }) },
        failure => { if (current) setOverview({ key: lookup, error: (failure as Error).message }) },
      )
    }, 80)
    return () => { current = false; window.clearTimeout(timer) }
  }, [lookup])

  /** Close Home before entering an existing editor or one of its workspaces. */
  const enter = (action: () => void) => { onClose(); action() }

  if (copy || startInCreation || creating) return <FolderProjectCreation mode={creating ?? creationMode} projects={projects} copy={copy} error={error}
    onBack={copy || startInCreation ? onClose : () => {
      setCreating(undefined)
      requestAnimationFrame(() => newProjectButton.current?.focus({ preventScroll: true }))
    }} />

  const recent = <section className="desktop-recent" aria-labelledby="recent-projects-title">
        <div className="desktop-project-column-title">
          <h2 id="recent-projects-title">Recent Projects</h2>
          <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.openFolder}>Open Project Folder…</button>
        </div>
        {projects.recent.length ? <ul>
          {projects.recent.map(project => <li key={project.key} className="desktop-recent-row"
            onContextMenu={event => { setTarget(project); menu.open(event) }}>
            <button type="button" className="desktop-project-card" disabled={projects.busy} aria-pressed={selected?.key === project.key}
              onClick={() => {
                setKind(initialKind)
                setShowExamples(false)
                setSelectedKey(project.key)
              }} title={project.folder}
              onKeyDown={event => {
                if (isContextKey(event)) { event.preventDefault(); setTarget(project); menu.open(contextMenuAnchor(event.currentTarget)) }
              }}>
              <WelcomeIcon name="folder" size={20} />
              <span><strong>{project.name}</strong><small>{project.folder}</small></span>
              {!project.available && <small className="desktop-project-unavailable">Unavailable</small>}
            </button>
            <button type="button" className="desktop-menu-trigger desktop-project-more" disabled={projects.busy}
              aria-label={`Project actions for ${project.name}`} aria-haspopup="menu"
              onClick={event => { setTarget(project); menu.open(contextMenuAnchor(event.currentTarget)) }}><WelcomeIcon name="more" size={16} /></button>
          </li>)}
        </ul> : <p className="desktop-empty-projects">Projects you create or open will appear here.</p>}
        <button type="button" className="desktop-menu-trigger desktop-import-legacy" disabled={projects.busy} onClick={onImport}>Open Scene JSON…</button>
        {desktopExamples() && <button type="button" className="desktop-menu-trigger desktop-import-legacy"
          aria-pressed={showExamples} disabled={projects.busy} onClick={() => { setSelectedKey(undefined); setShowExamples(true) }}>Examples</button>}
      </section>
  const detail = showExamples
    ? <ExampleCatalog busy={projects.busy} onBack={() => setShowExamples(false)} onOpen={async item => {
      const opened = await projects.openExample(item)
      if (opened) onClose()
      return opened
    }} />
    : selected ? <section className="desktop-home-gallery" aria-labelledby="home-viewports-title">
        <div className="desktop-project-column-title desktop-home-detail-heading">
          <div className="min-w-0">
            <h2 id="home-viewports-title" className="truncate" title={selected.name}>{selected.name}</h2>
            <p className="desktop-project-location-label" title={selected.folder}>{selected.folder}</p>
          </div>
          <button type="button" className="desktop-project-button desktop-primary"
            disabled={projects.busy || !selected.available}
            onClick={() => live ? onBrowseActive(kind) : projects.openRecent(selected.key)}>Open Project</button>
        </div>
        <div className="desktop-home-actions desktop-home-project-actions" aria-label="Selected project actions">
          <button type="button" className="desktop-project-button" disabled={projects.busy}
            onClick={() => setSelectedKey(undefined)}>Back to Recent Projects</button>
          <button type="button" className="desktop-project-button" disabled={projects.busy || !selected.available}
            onClick={() => projects.requestRename(selected)}><WelcomeIcon name="edit" size={14} /> Rename…</button>
          <button type="button" className="desktop-project-button" disabled={projects.busy}
            onClick={() => projects.removeRecent(selected.key)}><WelcomeIcon name="hide" size={14} /> Remove from Recent Projects</button>
          <button type="button" className="desktop-project-button" aria-haspopup="menu" disabled={projects.busy}
            onClick={event => { setTarget(selected); menu.open(contextMenuAnchor(event.currentTarget)) }}>
            <WelcomeIcon name="more" size={14} /> More actions
          </button>
        </div>
        {selected.available ? <>
          <div className="desktop-viewport-switch" role="group" aria-label="Viewport type">
            <button type="button" aria-pressed={kind === '2d'} onClick={() => setKind('2d')}><WelcomeIcon name="viewport" size={15} /> 2D</button>
            <button type="button" aria-pressed={kind === '3d'} onClick={() => setKind('3d')}><WelcomeIcon name="box" size={15} /> 3D</button>
          </div>
          {live ? <DesktopViewportGallery {...liveGallery} showNewCard={false}
            onOpen={id => enter(() => liveGallery.onOpen(id))}
            onRename={id => enter(() => liveGallery.onRename?.(id))} />
            : saved?.viewports ? <DesktopViewportGallery kind={kind} projectKey={selected.key} recent busy={projects.busy} images={emptyImages}
                scenes={saved.viewports[kind].map(viewport => ({
                  ...viewport, size: viewport.size ?? (kind === '3d' ? defaultModelRenderSettings() : defaultCanvas),
                }))}
                savedPaths={new Map(saved.viewports[kind].flatMap(viewport => viewport.preview ? [[viewport.id, viewport.preview]] : []))}
                onOpen={sceneId => projects.openRecent(selected.key, { kind, sceneId })} />
              : <p className="desktop-empty-projects" role={saved?.error ? 'alert' : 'status'}>{saved?.error ?? 'Loading viewports…'}</p>}
          {(live ? liveGallery.scenes.length === 0 : saved?.viewports?.[kind].length === 0) &&
            <p className="desktop-empty-projects">No {kind.toUpperCase()} viewports in this project.</p>}
        </> : <p className="desktop-empty-projects">The project folder is unavailable.</p>}
      </section> : undefined
  return <>
    <DesktopHome onCloseProject={onCloseProject} homeTab={homeTab} local={projects.recent} onSelectProject={key => {
      setKind(initialKind)
      setShowExamples(false)
      setSelectedKey(key)
    }} onPublicExample={projects.openExample} version={version} update={update} onCheckUpdates={onCheckUpdates} busy={projects.busy} error={error} recent={recent} detail={detail} newProjectRef={newProjectButton} onResume={onResume}
      onDismissProject={() => { setSelectedKey(undefined); setShowExamples(false) }} onNewProject={mode => setCreating(mode === 'texture' ? 'image' : mode === 'graphics' ? '2d' : '3d')}
      onOpenMode={mode => enter(() => onOpenMode?.(mode))} onOpenFolder={projects.openFolder} onOpenExample={async item => {
        const opened = await projects.openHubExample(item)
        if (opened) onClose()
        return opened
      }}
      onContinue={() => enter(() => { if (initialKind === '2d' && active2D) graphics.onOpen(active2D.id)
        else if (!projects.project && !active2D && !modeling.scenes.length) onOpenBlank() })} />
    {menu.state && target && <ContextMenu {...menu.state} items={projectMenuItems(target, projects, false, true)}
      onClose={menu.close} autoFocus />}
  </>
}

/** Create a native folder project or save a copy while keeping writes with
 * the existing project controller. The full-page form remains available
 * during validation and I/O errors. */
function FolderProjectCreation({ mode, projects, copy, error, onBack }: {
  mode: DocumentKind; projects: DesktopProjectController; copy: boolean; error: string | null; onBack(): void
}) {
  const nameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [preset, setPreset] = useState('youtube')
  const [fps, setFps] = useState(30)
  const location = projects.location || projects.defaultFolder || 'Documents / Chorono Projects'
  useEffect(() => { nameInput.current?.focus({ preventScroll: true }) }, [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!projects.busy) projects.create({ name, mode, presetId: preset, frameRate: fps, custom: !!projects.location, copy })
  }

  return <DesktopCreationPage icon="folder" title={copy ? 'Save as Folder Project' : 'New Project'}
    description={copy ? 'Save the current project to a new folder.' : 'Choose the project folder and set up your first ' + (mode === 'image' ? 'image.' : mode.toUpperCase() + ' scene.')}
    onBack={projects.busy ? undefined : onBack}>
    <form className={creation.form} onSubmit={submit}>
      <label className={creation.field}>Project name
        <input ref={nameInput} value={name} maxLength={80} disabled={projects.busy}
          placeholder="Leave blank for an automatic name" onChange={event => setName(event.target.value)} />
      </label>
      <fieldset className={styles.projectLocation}>
        <legend>Location</legend>
        <p title={location}>{location}</p>
        <div>
          <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.chooseDestination}>Choose Folder…</button>
          {projects.location && <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.useDefault}>Use Default</button>}
        </div>
      </fieldset>
      {!copy && <>
        <fieldset>
          <legend>Canvas size</legend>
          <div className={creation.presets}>
            {formats.map(({ id, label }) => {
              const dimensions = COMPOSITION_PRESETS.find(format => format.id === id)
              return <button type="button" key={id} className={creation.preset} aria-pressed={id === preset}
                disabled={projects.busy} onClick={() => setPreset(id)}>
                <strong>{label}</strong><small>{dimensions?.width} × {dimensions?.height}</small>
              </button>
            })}
          </div>
        </fieldset>
        {mode === '2d' && <label className={creation.field}>Frame rate
          <select value={fps} disabled={projects.busy} onChange={event => setFps(Number(event.target.value))}>
            {[24, 30, 60].map(rate => <option key={rate} value={rate}>{rate} FPS</option>)}
          </select>
        </label>}
      </>}
      {error && <p className={creation.error} role="alert">{error}</p>}
      <div className={creation.actions}>
        <button type="submit" className="desktop-primary desktop-project-submit" disabled={projects.busy}>
          {copy ? 'Save Project Copy' : 'Create Project'}
        </button>
      </div>
    </form>
  </DesktopCreationPage>
}
