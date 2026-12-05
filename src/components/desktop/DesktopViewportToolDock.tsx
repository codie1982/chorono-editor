'use client'

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import ToolGroup, { type ToolGroupProps } from '@/components/TopToolbar/ToolGroup'
import { viewportToolbarDockEdge, viewportToolbarEdgeKeys, type ViewportToolbarDockEdge } from './viewportToolbarDockEdge'

type Edge = ViewportToolbarDockEdge
const storageKey = 'chorono.desktop.viewport-tool-edge'

/** Dock the viewport tools on the work-area perimeter without remounting
 * the canvas or moving its dock panels. Pointer capture belongs to the grip,
 * and placement is an editor preference independent of scene serialization. */
export function DesktopViewportToolDock({ tools, children }: { tools?: ToolGroupProps; children: ReactNode }) {
  const area = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [edge, setEdge] = useState<Edge>('left')
  const [candidate, setCandidate] = useState<Edge | null>(null)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved === 'left' || saved === 'right' || saved === 'top' || saved === 'bottom') setEdge(saved)
    } catch { /* The default remains usable if storage is unavailable. */ }
  }, [])
  const place = (next: Edge) => {
    setEdge(next)
    try { localStorage.setItem(storageKey, next) } catch { /* Keep the chosen edge for this session. */ }
  }
  const cancel = () => { drag.current = null; setCandidate(null) }

  /** Find the nearest edge of the work area in CSS pixels. A short click and
   * a release outside the work area leave the current edge selected. */
  const target = (event: PointerEvent): Edge | null => {
    const start = drag.current, bounds = area.current?.getBoundingClientRect()
    if (!bounds || !start || event.pointerId !== start.id) return null
    return viewportToolbarDockEdge(bounds, start, { x: event.clientX, y: event.clientY })
  }

  return <div ref={area} className="desktop-tool-workarea relative flex min-w-0 min-h-0 flex-1"
    data-tool-edge={tools ? edge : undefined} data-tool-drop={candidate ?? undefined}>
    {children}
    {tools && <aside className="desktop-tool-rail" aria-label="Viewport tool rail" data-panel="canvas">
      <button type="button" className="desktop-tool-grip" aria-label="Move viewport tools"
        title="Drag to an edge or use the arrow keys to dock viewport tools"
        onPointerDown={event => {
          if (event.button !== 0) return
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={event => { if (drag.current) setCandidate(target(event)) }}
        onPointerUp={event => { const next = target(event); cancel(); if (next) place(next) }}
        onPointerCancel={cancel} onLostPointerCapture={cancel}
        onKeyDown={event => {
          const side = viewportToolbarEdgeKeys[event.key]
          if (!side && event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          cancel()
          if (side) place(side)
        }}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
          <path d="M3 4h2v2H3zm3 0h2v2H6zm3 0h2v2H9zM3 8h2v2H3zm3 0h2v2H6zm3 0h2v2H9z"/>
        </svg>
      </button>
      <div className="desktop-tool-scroll">
        <ToolGroup {...tools} dockEdge={edge} vertical={edge === 'left' || edge === 'right'} />
      </div>
    </aside>}
  </div>
}
