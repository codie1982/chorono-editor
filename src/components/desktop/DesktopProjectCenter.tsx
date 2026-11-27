'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { COMPOSITION_PRESETS } from '@/lib/types'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { DesktopProjectController } from './useDesktopProjects'

const formats = [
  { id: 'youtube', label: 'Landscape' },
  { id: 'square', label: 'Square' },
  { id: 'story', label: 'Portrait' },
]

/** Desktop startup and Home share the same profile-backed project list,
 * native destination picker and existing composition presets. */
export function DesktopProjectCenter({ projects, copy, onClose, onImport, legacyError }: {
  projects: DesktopProjectController; legacyError: string | null; copy: boolean; onClose(): void; onImport(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [preset, setPreset] = useState('youtube')
  const [fps, setFps] = useState(30)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  /** Keep the dialog visible while the native project is being created. */
  const create = (event: FormEvent) => {
    event.preventDefault()
    projects.create({ name, presetId: preset, frameRate: fps, custom: !!projects.location, copy })
  }

  return <dialog ref={dialog} className="desktop-project-center" aria-labelledby="project-center-title"
    onCancel={event => { event.preventDefault(); if (!projects.busy) onClose() }} onKeyDown={event => event.stopPropagation()}>
    <header className="desktop-project-center-header">
      <div className="flex items-center gap-3">
        <img src="/desktop/chorono-icon.png" width={34} height={34} alt="" />
        <h1 id="project-center-title">Chorono Projects</h1>
      </div>
      <button type="button" className="desktop-menu-trigger" disabled={projects.busy} onClick={onClose}>
        Open editor <WelcomeIcon name="arrow" size={14} />
      </button>
    </header>
    <div className="desktop-project-center-grid">
      <section className="desktop-recent" aria-labelledby="recent-projects-title">
        <div className="desktop-project-column-title">
          <h2 id="recent-projects-title">Recent Projects</h2>
          <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.openFolder}>Open Project Folder…</button>
        </div>
        {projects.recent.length ? <ul>
          {projects.recent.map(project => <li key={project.key}>
            <button type="button" className="desktop-project-card" disabled={projects.busy || !project.available}
              onClick={() => projects.openRecent(project.key)} title={project.folder}>
              <WelcomeIcon name="folder" size={20} />
              <span><strong>{project.name}</strong><small>{project.folder}</small></span>
              <small>{project.available ? new Date(project.openedAt).toLocaleDateString() : 'Folder unavailable'}</small>
            </button>
          </li>)}
        </ul> : <p className="desktop-empty-projects">Projects you create or open will appear here.</p>}
        <button type="button" className="desktop-menu-trigger desktop-import-legacy" disabled={projects.busy} onClick={onImport}>Open Scene JSON…</button>
      </section>
      <section className="desktop-create-project" aria-labelledby="new-folder-project-title">
        <h2 id="new-folder-project-title">{copy ? 'Save as Folder Project' : 'New Project'}</h2>
        <form onSubmit={create}>
          <label>Project name<input value={name} maxLength={80} placeholder="Untitled Project"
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
      </section>
    </div>
    {(projects.error || legacyError) && <p className="desktop-project-error" role="alert">{projects.error || legacyError}</p>}
  </dialog>
}
