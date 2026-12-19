'use client'

import type { Layer } from '@/lib/types'
import { DesktopViewportGallery, type ViewportGalleryProps } from './DesktopViewportGallery'
import { DesktopDocumentGallery, type GalleryTools } from './DesktopDocumentGallery'

type ModelItem = Pick<Layer, 'id' | 'name'>

/** Production scene commands stay with the host, including standalone model
 * imports and the separate list of boxed composition models. */
export function DesktopViewportWorkspace({ gallery, tools, modelTools }: {
  gallery: ViewportGalleryProps; tools: GalleryTools
  modelTools?: { boxedModels: readonly ModelItem[]; importing: boolean; onImport(): void; onOpenBoxed(id: string): void }
}) {
  return <DesktopDocumentGallery kind={gallery.kind} tools={tools} busy={gallery.busy}
    onNew={gallery.onNew} createDisabled={gallery.createDisabled} empty={!gallery.scenes.length}
    extra={modelTools && <button type="button" className="desktop-project-button" disabled={gallery.busy}
      onClick={modelTools.onImport}>Open GLB / glTF</button>}>
        {modelTools?.importing && <p role="status" className="desktop-muted mb-3 text-sm">Opening 3D scene…</p>}
        <DesktopViewportGallery {...gallery} layout={tools.layout} showNewCard={false} />
        {!!modelTools?.boxedModels.length && <>
          <h2 className="mt-6 text-sm font-semibold">2D composition models</h2>
          <ul aria-label="2D composition models" className="mt-3 divide-y divide-[var(--desktop-line)] border-y border-[var(--desktop-line)]">
            {modelTools.boxedModels.map(model => <li key={model.id}>
              <button type="button" className="min-h-10 w-full truncate px-3 text-left text-sm hover:bg-[var(--desktop-raised)]"
                disabled={gallery.busy} onClick={() => modelTools.onOpenBoxed(model.id)}>{model.name}</button>
            </li>)}
          </ul>
        </>}
  </DesktopDocumentGallery>
}
