'use client'

import { useLayoutEffect, useRef, useState, useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { placeContextMenu } from '@/components/ui/ContextMenuPlacement'

/** Position a rich viewport control to the left of the scrollable tool rail.
 * Keep the panel within the window and restore its trigger after Escape. */
export function DesktopToolPopover({ label, icon, open, onOpenChange, wide, children }: {
  label: string; icon: ReactNode; open: boolean; onOpenChange(open: boolean): void; wide?: boolean; children: ReactNode
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const change = useRef(onOpenChange)
  change.current = onOpenChange
  const id = useId()
  const [position, setPosition] = useState({ left: 0, top: 0 })

  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return
    const menu = panel.current, button = trigger.current
    const place = () => {
      const anchor = button.getBoundingClientRect(), bounds = menu.getBoundingClientRect()
      setPosition(placeContextMenu({ x: anchor.left - bounds.width - 6, y: anchor.top,
        width: bounds.width, height: bounds.height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }))
    }
    place()
    menu.querySelector<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled)')?.focus()
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.contains(event.target) && !button.contains(event.target)) change.current(false)
    }
    const close = () => { change.current(false); button.focus({ preventScroll: true }) }
    const escape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return
      event.preventDefault(); event.stopPropagation(); close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', close)
    const observer = new ResizeObserver(place)
    observer.observe(menu)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return <>
    <button ref={trigger} type="button" className="flex h-8 w-8 items-center justify-center rounded border" aria-label={label} title={label}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onOpenChange(!open)}>{icon}</button>
    {open && createPortal(<div ref={panel} id={id} data-desktop-ui="" className={`desktop-tool-popup fixed z-[9999] rounded border shadow-xl ${wide ? 'w-72 max-h-[calc(100vh-8px)] overflow-y-auto' : 'w-48'}`}
      style={position} onKeyDown={event => { event.stopPropagation() }}>{children}</div>, document.body)}
  </>
}
