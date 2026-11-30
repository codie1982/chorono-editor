'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { COMPOSITION_PRESETS } from '@/lib/types'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import ContextMenu, { useContextMenu } from '@/components/ui/ContextMenu'
import { DesktopViewportGallery, type ViewportGalleryProps } from './DesktopViewportGallery'
import { contextMenuAnchor, isContextKey, projectMenuItems } from './projectMenus'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { desktopProjects, type DesktopProject, type RecentProjectViewports } from './desktopProjects'
import type { ViewportKind } from './viewportPreviews'
import type { DesktopProjectController } from './useDesktopProjects'

const defaultCanvas = { width: 1920, height: 1080 }
const emptyImages = new Map<string, string>()

const formats = [
  { id: 'youtube', label: 'Landscape' },
  { id: 'square', label: 'Square' },
  { id: 'story', label: 'Portrait' },
]

/** Desktop startup and Home share the same profile-backed project list,
 * native destination picker and existing composition presets. */
export function DesktopProjectCenter({ projects, copy, onClose, onImport, legacyError, graphics, modeling, initialKind, onBrowseActive }: {
  projects: DesktopProjectController; legacyError: string | null; copy: boolean; onClose(): void; onImport(): void; initialKind: '2d' | '3d'; graphics: ViewportGalleryProps; modeling: ViewportGalleryProps; onBrowseActive(kind: ViewportKind): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const menu = useContextMenu()
  const [target, setTarget] = useState<DesktopProject>()
  const [kind, setKind] = useState(initialKind)
  const [selectedKey, setSelectedKey] = useState<string>()
  const [overview, setOverview] = useState<{ key: string; viewports?: RecentProjectViewports; error?: string }>()
  const selected = !copy ? projects.recent.find(project => project.key === selectedKey) : undefined
  const live = !!selected && selected.key === projects.project?.key
  const lookup = selected?.available && !live ? selected.key : undefined
  const saved = overview?.key === lookup ? overview : undefined
  const active2D = graphics.scenes.find(scene => scene.active)
  const liveGallery = kind === '2d' ? graphics : modeling
  const [name, setName] = useState('')
  const [preset, setPreset] = useState('youtube')
  const [fps, setFps] = useState(30)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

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

  /** Keep the dialog visible while the native project is being created. */
  const create = (event: FormEvent) => {
    event.preventDefault()
    projects.create({ name, presetId: preset, frameRate: fps, custom: !!projects.location, copy })
  }

  /** Dismiss the startup modal before opening the editor or a scene form. */
  const enter = (action: () => void) => { onClose(); action() }

  return <dialog ref={dialog} className="desktop-project-center" aria-labelledby="project-center-title"
    onCancel={event => { event.preventDefault(); if (!projects.busy) onClose() }} onKeyDown={event => event.stopPropagation()}>
    <header className="desktop-project-center-header">
      <div className="flex items-center gap-3">
        <img src="/desktop/chorono-icon.png" width={34} height={34} alt="" />
        <h1 id="project-center-title">Chorono Projects</h1>
      </div>
      <div className="desktop-home-actions">
        {!copy && <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={() => {
          setSelectedKey(undefined)
          requestAnimationFrame(() => nameInput.current?.focus())
        }}><WelcomeIcon name="plus" size={14} /> New Project…</button>}
        <button type="button" className="desktop-menu-trigger" disabled={projects.busy} onClick={() => enter(() => { if (initialKind === '2d' && active2D) graphics.onOpen(active2D.id) })}>
          Open editor <WelcomeIcon name="arrow" size={14} />
        </button>
      </div>
    </header>
    <div className="desktop-project-center-grid">
      <section className="desktop-recent" aria-labelledby="recent-projects-title">
        <div className="desktop-project-column-title">
          <h2 id="recent-projects-title">Recent Projects</h2>
          <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.openFolder}>Open Project Folder…</button>
        </div>
        {projects.recent.length ? <ul>
          {projects.recent.map(project => <li key={project.key} className="desktop-recent-row"
            onContextMenu={event => { setTarget(project); menu.open(event) }}>
            <button type="button" className="desktop-project-card" disabled={projects.busy || copy} aria-pressed={selected?.key === project.key}
              onClick={() => {
                setKind(initialKind)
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
      </section>
      {selected ? <section className="desktop-home-gallery" aria-labelledby="home-viewports-title">
        <div className="desktop-project-column-title desktop-home-detail-heading">
          <div className="min-w-0">
            <h2 id="home-viewports-title" className="truncate" title={selected.name}>{selected.name}</h2>
            <p className="desktop-project-location-label" title={selected.folder}>{selected.folder}</p>
          </div>
          <button type="button" className="desktop-project-button desktop-primary"
            disabled={projects.busy || !selected.available}
            onClick={() => live ? onBrowseActive(kind) : projects.openRecent(selected.key, { kind })}>Open Project</button>
        </div>
        <div className="desktop-home-actions desktop-home-project-actions" aria-label="Selected project actions">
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
      </section> : <section className="desktop-create-project" aria-labelledby="new-folder-project-title">
        <h2 id="new-folder-project-title">{copy ? 'Save as Folder Project' : 'New Project'}</h2>
        <form onSubmit={create}>
          <label>Project name<input ref={nameInput} value={name} maxLength={80} placeholder="Leave blank for an automatic name"
            onChange={event => setName(event.target.value)} /></label>
          <div className="desktop-project-location">
            <span>Location</span>
            <p title={projects.location || projects.defaultFolder || undefined}>
              {projects.location || projects.defaultFolder || 'Documents / Chorono Projects'}
            </p>
            <div className="flex gap-2">
              <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.chooseDestination}>Choose Folder…</button>
              {projects.location && <button type="button" className="desktop-menu-trigger" disabled={projects.busy} onClick={projects.useDefault}>Use Default</button>}
            </div>
          </div>
          {!copy && <>
            <fieldset>
              <legend>Canvas size</legend>
              <div className="desktop-project-formats">
                {formats.map(({ id, label }) => {
                  const dimensions = COMPOSITION_PRESETS.find(format => format.id === id)
                  return <button type="button" key={id} aria-pressed={id === preset} onClick={() => setPreset(id)}>
                    <strong>{label}</strong><small>{dimensions?.width} × {dimensions?.height}</small>
                  </button>
                })}
              </div>
            </fieldset>
            <label>Frame rate<select value={fps} onChange={event => setFps(Number(event.target.value))}>
              {[24, 30, 60].map(rate => <option key={rate} value={rate}>{rate} FPS</option>)}
            </select></label>
          </>}
          <button type="submit" className="desktop-primary desktop-project-submit" disabled={projects.busy}>{copy ? 'Save Project Copy' : 'Create Project'}</button>
        </form>
      </section>}
    </div>
    {menu.state && target && <ContextMenu {...menu.state} items={projectMenuItems(target, projects, false, true)}
      onClose={menu.close} autoFocus portalTarget={dialog.current} />}
    {(projects.error || legacyError) && <p className="desktop-project-error" role="alert">{projects.error || legacyError}</p>}
  </dialog>
}
