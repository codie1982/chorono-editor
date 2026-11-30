'use client'

import type { ReactNode } from 'react'
import type { Layer } from '@/lib/types'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DesktopViewportGallery, type ViewportGalleryLayout, type ViewportGalleryProps } from './DesktopViewportGallery'

type ModelItem = Pick<Layer, 'id' | 'name'>

/** The shared Graphics and Modeling hub owns workspace navigation only.
 * The editor supplies the gallery, current project tree and 3D-only actions. */
export function DesktopViewportWorkspace({ gallery, projectTree, onNewProject, modelTools, graphicsLayout, onGraphicsLayoutChange }: {
  gallery: ViewportGalleryProps
  projectTree?: ReactNode
  onNewProject(): void
  graphicsLayout: ViewportGalleryLayout
  onGraphicsLayoutChange(layout: ViewportGalleryLayout): void
  modelTools?: { boxedModels: readonly ModelItem[]; importing: boolean; onImport(): void; onOpenBoxed(id: string): void }
}) {
  const isGraphics = gallery.kind === '2d'
  return <section aria-labelledby="desktop-workspace-viewports" className="absolute inset-0 flex min-w-0">
    {projectTree && <aside className="desktop-model-project">{projectTree}</aside>}
    <div className="desktop-workspace-gallery min-w-0 flex-1 overflow-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="desktop-project-column-title mb-4 flex-wrap">
          <div className="flex items-center gap-2">
            <h1 id="desktop-workspace-viewports" className="text-xl font-semibold">{isGraphics ? '2D' : '3D'} Viewports</h1>
            {modelTools && <DocumentationHelp topic="editor/3d" compact />}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {isGraphics && <div className="desktop-viewport-switch desktop-viewport-layout" role="group" aria-label="Viewport layout">
              <button type="button" aria-pressed={graphicsLayout === 'mosaic'} onClick={() => onGraphicsLayoutChange('mosaic')}>
                <WelcomeIcon name="mosaic" size={15} /> Mosaic
              </button>
              <button type="button" aria-pressed={graphicsLayout === 'grid'} onClick={() => onGraphicsLayoutChange('grid')}>
                <WelcomeIcon name="grid" size={15} /> Grid
              </button>
            </div>}
            {isGraphics && <button type="button" className="desktop-project-button desktop-primary inline-flex min-h-8 items-center gap-1.5"
              disabled={gallery.busy || gallery.createDisabled} onClick={gallery.onNew}>
              <WelcomeIcon name="plus" size={15} /> New 2D Viewport
            </button>}
            {modelTools && <button type="button" className="desktop-project-button" disabled={gallery.busy}
              onClick={modelTools.onImport}>Open GLB / glTF</button>}
            <button type="button" className="desktop-project-button" disabled={gallery.busy}
              onClick={onNewProject}>New Project…</button>
          </div>
        </div>
        {modelTools?.importing && <p role="status" className="desktop-muted mb-3 text-sm">Opening 3D scene…</p>}
        <DesktopViewportGallery {...gallery} layout={isGraphics ? graphicsLayout : 'grid'} showNewCard={!isGraphics} />
        {!!modelTools?.boxedModels.length && <>
          <h2 className="mt-6 text-sm font-semibold">2D composition models</h2>
          <ul aria-label="2D composition models" className="mt-3 divide-y divide-[var(--desktop-line)] border-y border-[var(--desktop-line)]">
            {modelTools.boxedModels.map(model => <li key={model.id}>
              <button type="button" className="min-h-10 w-full truncate px-3 text-left text-sm hover:bg-[var(--desktop-raised)]"
                disabled={gallery.busy} onClick={() => modelTools.onOpenBoxed(model.id)}>{model.name}</button>
            </li>)}
          </ul>
        </>}
      </div>
    </div>
  </section>
}
