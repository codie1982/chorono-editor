'use client'

import { useEffect, useRef, useState } from 'react'
import { documentationPages, documentationUrl, type DocumentationTopic } from '@/components/help/documentation'
import { makeRegistry } from '@/components/dock/registry'
import { DockPanelWindowPortals, useDockPanelWindows } from './DockPanelWindows'

const guides: Partial<Record<DocumentationTopic, string>> = {
  'editor/projects': 'Open a portable Chorono JSON project from File. Use Save Scene JSON to save a shareable copy. Local recovery restores your current editing session and a bounded Undo history.',
  'editor/canvas/tools': 'Use the right tool rail or the Tools menu to select a tool. In 2D Graphics, Layers and Properties stay beside the canvas while the timeline is available from Window.',
  'editor/timeline': 'Open the Timeline in 2D Graphics. Select a layer and place the playhead at the time you want before adding a key. The active timeline determines where keys are added.',
  'editor/preview': 'Use the viewport preview in 2D Graphics to test the active composition.',
}
const catalog = Object.entries(documentationPages) as [DocumentationTopic, string][]

/** Search a bundled title/path index. Expanded topics show an offline quick
 * start when available and link to their canonical Chorono web guide. */
export function DesktopHelperDocs({ open, onClose }: { open: boolean; onClose(): void }) {
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState<DocumentationTopic>('editor/projects')
  const field = useRef<HTMLInputElement>(null)
  const windows = useDockPanelWindows('help', open)
  const detached = windows.openWindows.length > 0
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    return () => { if (previous?.isConnected) previous.focus() }
  }, [open])
  useEffect(() => { if (open && !detached) field.current?.focus() }, [open, detached])
  const keywords = query.trim().toLowerCase().split(/\s+/)
  const matches = catalog.filter(([id, title]) => keywords.every(term => `${title} ${id}`.toLowerCase().includes(term)))
  const content = <div className="desktop-helper-content">
    <label className="sr-only" htmlFor="helper-docs-search">Search Helper Docs</label>
    <input ref={field} id="helper-docs-search" type="search" value={query} onChange={event => setQuery(event.target.value)}
      placeholder="Search Helper Docs" className="desktop-helper-search" />
    <div className="desktop-helper-article">
      <h3>{documentationPages[topic]}</h3>
      {guides[topic] && <p>{guides[topic]}</p>}
      <a target="_blank" rel="noopener noreferrer" href={documentationUrl(topic)}>Read full guide on chorono.com ↗</a>
    </div>
    {matches.length ? <ul aria-label="Help topics">
      {matches.map(([id, title]) => <li key={id}>
        <button type="button" aria-pressed={topic === id} onClick={() => setTopic(id)}>{title}</button>
      </li>)}
    </ul> : <p role="status" className="desktop-muted text-sm">No matching guides.</p>}
  </div>
  const panel = { id: 'documentation', title: 'Helper Docs', render: () => content }

  if (!open) return null
  return <>
    {!detached && <aside className="desktop-helper-panel desktop-surface" aria-label="Helper Docs"
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
      <header className="flex items-center justify-between gap-2 border-b border-[var(--desktop-line)] px-3 py-1">
        <h2 className="text-sm font-semibold">Helper Docs</h2>
        <div className="flex items-center">
          <button type="button" className="desktop-menu-trigger" onClick={() => windows.openWindow(panel)}>Open in Window</button>
          <button type="button" className="desktop-menu-trigger" aria-label="Close Helper Docs" onClick={onClose}>×</button>
        </div>
      </header>
      {content}
    </aside>}
    <DockPanelWindowPortals panels={windows} registry={makeRegistry([panel])} onDock={() => undefined} />
  </>
}
