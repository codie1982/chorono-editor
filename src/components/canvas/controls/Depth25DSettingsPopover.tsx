'use client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { placeContextMenu } from '@/components/ui/ContextMenuPlacement'

/** Feature-owned nonmodal settings popover. Portals escape the canvas pan/
 * overflow containers; the existing bounded-menu placement keeps every field
 * reachable in short windows. Owns outside-click/resize listeners only while
 * open, restores trigger focus on Escape/Close and releases them on unmount. */
export function Depth25DSettingsPopover({ children, className }: { children: ReactNode; className: string }) {
  const [open, setOpen] = useState(false), [position, setPosition] = useState({ left: 4, top: 4 })
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null)
  const close = () => { setOpen(false); trigger.current?.focus() }
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect(), box = panel.current?.getBoundingClientRect()
      if (anchor && box) setPosition(placeContextMenu({ x: anchor.right - box.width, y: anchor.bottom + 6,
        width: box.width, height: box.height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }))
    }
    place(); panel.current?.focus()
    const observer = new ResizeObserver(place)
    if (panel.current) observer.observe(panel.current)
    window.addEventListener('resize', place)
    return () => { observer.disconnect(); window.removeEventListener('resize', place) }
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return <>
    <button ref={trigger} type="button" aria-label="2.5D viewport settings" aria-expanded={open} className={className}
      onClick={() => setOpen(value => !value)} onKeyDown={event => { if (event.key === 'Escape') close() }}>Depth</button>
    {open && createPortal(<div ref={panel} role="dialog" aria-label="2.5D settings" tabIndex={-1} data-viewport-cursor-block
      style={{ position: 'fixed', ...position, width: 'min(288px, calc(100vw - 16px))', maxHeight: 'min(70vh, 640px)', zIndex: 10000 }}
      className="overflow-auto rounded border border-slate-600 bg-slate-900 p-3 text-xs text-slate-100 shadow-xl focus:outline-none"
      onPointerDown={event => event.stopPropagation()} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') close() }}>
      <div className="mb-3 flex items-center justify-between gap-3"><strong>2.5D viewport</strong>
        <button type="button" aria-label="Close 2.5D settings" onClick={close} className={className}>Close</button></div>
      {children}
    </div>, document.body)}
  </>
}
