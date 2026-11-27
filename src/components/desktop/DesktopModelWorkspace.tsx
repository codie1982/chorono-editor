'use client'

import type { ReactNode } from 'react'
import type { Layer } from '@/lib/types'

type ModelItem = Pick<Layer, 'id' | 'name'>
const button = 'min-h-9 rounded border border-[var(--desktop-line)] px-3 text-sm enabled:hover:bg-[var(--desktop-raised)] disabled:opacity-50'

/** Shows the scene library alongside the same Project organizer used by 2D.
 * Boxed composition content retains its own entry points. */
export function DesktopModelWorkspace({ models, boxedModels, importing, projectTree, onNew, onImport, onOpen, onRename, onOpenBoxed }: {
  models: readonly ModelItem[]; boxedModels: readonly ModelItem[]; importing: boolean; projectTree?: ReactNode
  onNew(): void; onImport(): void; onOpen(id: string): void; onRename(id: string): void; onOpenBoxed(id: string): void
}) {
  return <section aria-labelledby="desktop-model-title" className="absolute inset-0 flex min-w-0">
    {projectTree && <aside className="desktop-model-project">{projectTree}</aside>}
    <div className="min-w-0 flex-1 overflow-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <h1 id="desktop-model-title" className="text-xl font-semibold">3D Scenes</h1>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={`${button} desktop-primary`} disabled={importing} onClick={onNew}>New 3D scene</button>
          <button type="button" className={button} disabled={importing} onClick={onImport}>Open GLB / glTF</button>
        </div>
        {importing && <p role="status" className="desktop-muted mt-3 text-sm">Opening 3D scene…</p>}
        {models.length ? <ul aria-label="Project 3D scenes" className="mt-5 divide-y divide-[var(--desktop-line)] border-y border-[var(--desktop-line)]">
          {models.map(model => <li key={model.id} className="flex items-center gap-1">
            <button type="button" className="min-h-10 min-w-0 flex-1 truncate px-3 text-left text-sm hover:bg-[var(--desktop-raised)]"
              disabled={importing} onClick={() => onOpen(model.id)} onKeyDown={event => {
                if (event.key === 'F2') { event.preventDefault(); onRename(model.id) }
              }}>{model.name}</button>
            <button type="button" aria-label={`Rename ${model.name}`} className="desktop-project-button mx-1 shrink-0"
              disabled={importing} onClick={() => onRename(model.id)}>Rename</button>
          </li>)}
        </ul> : <p className="desktop-muted mt-5 text-sm">This project has no 3D scenes yet.</p>}
        {!!boxedModels.length && <>
          <h2 className="mt-6 text-sm font-semibold">2D composition models</h2>
          <ul aria-label="2D composition models" className="mt-3 divide-y divide-[var(--desktop-line)] border-y border-[var(--desktop-line)]">
            {boxedModels.map(model => <li key={model.id}><button type="button" className="min-h-10 w-full truncate px-3 text-left text-sm hover:bg-[var(--desktop-raised)]"
              disabled={importing} onClick={() => onOpenBoxed(model.id)}>{model.name}</button></li>)}
          </ul>
        </>}
      </div>
    </div>
  </section>
}
