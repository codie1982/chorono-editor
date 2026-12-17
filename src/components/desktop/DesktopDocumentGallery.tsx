'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import type { ViewportGalleryLayout } from './DesktopViewportGallery'
import type { DocumentKind } from './projectDocuments'

const presentation = {
  image: { title: 'Image Editor', create: 'New image', help: 'editor/projects', empty: 'No saved images or sprites in this project yet.' },
  '2d': { title: '2D Viewports', create: 'New 2D Viewport', help: 'editor/desktop', empty: 'No 2D scenes in this project yet.' },
  '3d': { title: '3D Viewports', create: 'New 3D viewport', help: 'editor/3d', empty: 'No 3D scenes in this project yet.' },
} as const

export interface GalleryTools {
  projectTree?: ReactNode
  layout: ViewportGalleryLayout
  onLayout(layout: ViewportGalleryLayout): void
  onNewProject(): void
  onOpenSource(): void
  onShowProject(): void
}

/** Common keyboard order and responsive header for the three document pickers.
 * The owning editor supplies format-specific operations and owns draft state. */
export function DesktopDocumentGallery({ kind, tools, busy, createDisabled, onNew, children, extra, focusNew, empty }: {
  kind: DocumentKind; tools: GalleryTools; busy?: boolean; createDisabled?: boolean
  onNew?(): void; children: ReactNode; extra?: ReactNode; focusNew?: boolean; empty?: boolean
}) {
  const id = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const create = useRef<HTMLButtonElement>(null)
  const mode = presentation[kind]
  const [panelWidth, setPanelWidth] = useState<number>()
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem('chorono.desktop.gallery-width'))
      if (saved >= 192 && saved <= 500) setPanelWidth(saved)
    } catch { /* Keep automatic panel sizing. */ }
  }, [])
  const resize = (width: number) => {
    const next = Math.round(Math.max(192, Math.min(width, 500)))
    setPanelWidth(next)
    try { localStorage.setItem('chorono.desktop.gallery-width', String(next)) } catch { /* Session only. */ }
  }
  useEffect(() => { (focusNew ? create : title).current?.focus({ preventScroll: true }) }, [focusNew, kind])
  return <section aria-labelledby={id} className="absolute inset-0 flex min-w-0 desktop-document-gallery">
    {tools.projectTree && <aside className="desktop-model-project" style={{ width: panelWidth }}>{tools.projectTree}
      <div role="separator" tabIndex={0} aria-label="Project panel width" aria-orientation="vertical"
        aria-valuemin={192} aria-valuemax={500} aria-valuenow={panelWidth ?? 320}
        onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            resize(event.clientX - event.currentTarget.parentElement!.getBoundingClientRect().left)
        }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          resize(event.currentTarget.parentElement!.offsetWidth + (event.key === 'ArrowLeft' ? -16 : 16))
        }} />
    </aside>}
    <div className="desktop-workspace-gallery min-w-0 flex-1 overflow-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="desktop-project-column-title mb-4 flex-wrap gap-3">
          <div className="flex items-center gap-2">
            {!tools.projectTree && <button className="desktop-project-button" onClick={tools.onShowProject} aria-label="Show project panel"><WelcomeIcon name="folder" size={16} /></button>}
            <h1 id={id} ref={title} tabIndex={-1} className="text-xl font-semibold">{mode.title}</h1>
            <DocumentationHelp topic={mode.help} compact />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="desktop-viewport-switch desktop-viewport-layout" role="group" aria-label="Viewport layout">
              {(['mosaic', 'grid'] as const).map(layout => <button key={layout} type="button" aria-pressed={tools.layout === layout}
                onClick={() => tools.onLayout(layout)}><WelcomeIcon name={layout} size={15} /> {layout === 'grid' ? 'Grid' : 'Mosaic'}</button>)}
            </div>
            <button type="button" className="desktop-project-button" disabled={busy} onClick={tools.onOpenSource}>Open source document</button>
            {extra}
            <button type="button" className="desktop-project-button" disabled={busy} onClick={tools.onNewProject}>New Project…</button>
            <button ref={create} type="button" className="desktop-project-button desktop-primary inline-flex min-h-8 items-center gap-1.5"
              disabled={busy || createDisabled || !onNew} onClick={onNew}><WelcomeIcon name="plus" size={15} /> {mode.create}</button>
          </div>
        </header>
        {empty && <p className="desktop-muted rounded-md border border-dashed border-[var(--desktop-line)] px-4 py-6 text-sm">{mode.empty}</p>}
        {children}
      </div>
    </div>
  </section>
}
