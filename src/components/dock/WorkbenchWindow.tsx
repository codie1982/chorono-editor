'use client'

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { clamp } from '@/lib/canvas/math/coordinateMath'
import { PointerGestureSession } from '@/components/canvas/interactions/PointerGestureSession'

type Edge = 'left' | 'right' | 'top' | 'bottom'
type Box = { x: number; y: number; width: number; height: number }
type Layout = Box & { edge?: Edge; compact?: boolean }

const edges: readonly Edge[] = ['left', 'right', 'top', 'bottom']
const minWidth = 300
const minHeight = 145
const maxWidth = 760
const maxHeight = 860
const margin = 8
const compactSize = 38

/** User-owned tool window geometry is expressed in CSS pixels. Clamp sizes
 * and placement against the current workspace so the header stays reachable. */
function fit(layout: Layout, area: Box): Layout {
  const width = Math.min(area.width, clamp(layout.width, minWidth, maxWidth))
  const height = Math.min(area.height, clamp(layout.height, minHeight, maxHeight))
  return { ...layout, width, height,
    x: clamp(layout.x, area.x, area.x + area.width - width),
    y: clamp(layout.y, area.y, area.y + area.height - height) }
}

/** Floating, edge-attached and compact chrome for 2D authoring tools. Active
 * form and preview state stays mounted through every layout transition.
 * Only geometry is persisted per tool. Pointer cancellation rolls geometry
 * back; Escape in an idle window follows the normal tool-close workflow. */
export function WorkbenchWindow({ id, title, label, icon, help, onClose, children, center, compactable = true, startAt, onDock, panel }: {
  id: string; title: string; label: string; icon: string; help?: ReactNode
  onClose(): void; children: ReactNode; center?: boolean; compactable?: boolean
  panel?: boolean; startAt?: { x: number; y: number }; onDock?(edge: Edge): void
}) {
  const root = useRef<HTMLElement>(null)
  const gesture = useRef<PointerGestureSession | null>(null)
  const [layout, setLayout] = useState<Layout | null>(null)
  const [area, setArea] = useState<Box>({ x: 0, y: 0, width: 1024, height: 768 })
  const [hover, setHover] = useState<Edge>()
  const [ready, setReady] = useState(false)
  const storageKey = 'chorono.window.' + id
  const initialPoint = useRef(startAt)

  useEffect(() => {
    const workspace = document.querySelector('[data-workbench-area]')
    const measure = () => {
      const rect = workspace?.getBoundingClientRect()
      setArea(rect ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } :
        { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight })
    }
    const observer = workspace && new ResizeObserver(measure)
    if (workspace) observer?.observe(workspace)
    window.addEventListener('resize', measure)
    measure()
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null') as Layout | null
      if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite) &&
        (!saved.edge || edges.includes(saved.edge))) setLayout(initialPoint.current
          ? { ...saved, ...initialPoint.current, edge: undefined, compact: false } : saved)
    } catch { /* A missing or invalid profile uses the default placement. */ }
    setReady(true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      gesture.current?.dispose()
    }
  }, [storageKey])

  useEffect(() => {
    if (!ready) return
    const prior = document.activeElement as HTMLElement | null
    root.current?.focus({ preventScroll: true })
    return () => { if (prior?.isConnected) prior.focus({ preventScroll: true }) }
  }, [ready])


  if (area.width < 1 || area.height < 1) return null

  const defaultWidth = 420
  const defaultHeight = 560
  const initial = {
    x: initialPoint.current?.x ?? area.x + (center ? (area.width - defaultWidth) / 2 : area.width - defaultWidth - margin),
    y: initialPoint.current?.y ?? area.y + (center ? (area.height - defaultHeight) / 2 : margin),
    width: defaultWidth, height: defaultHeight,
  }
  const bounds = { x: area.x + margin, y: area.y + margin, width: Math.max(1, area.width - 2 * margin), height: Math.max(1, area.height - 2 * margin) }
  const stored = fit(layout ?? initial, bounds)
  const shown = { ...stored }
  if (shown.compact) shown.width = shown.height = compactSize
  else if (shown.edge === 'left' || shown.edge === 'right') shown.height = bounds.height
  else if (shown.edge) shown.width = bounds.width
  if (shown.edge === 'left') shown.x = bounds.x
  if (shown.edge === 'top') shown.y = bounds.y
  if (shown.edge === 'right') shown.x = bounds.x + bounds.width - shown.width
  if (shown.edge === 'bottom') shown.y = bounds.y + bounds.height - shown.height
  if (!shown.compact && (shown.edge === 'left' || shown.edge === 'right')) shown.y = bounds.y
  if (!shown.compact && (shown.edge === 'top' || shown.edge === 'bottom')) shown.x = bounds.x

  const save = (next: Layout) => {
    setLayout(next)
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* Layout remains usable for this session. */ }
  }
  const begin = (event: PointerEvent<HTMLElement>, resize: boolean) => {
    if (event.button !== 0 || gesture.current) return
    event.preventDefault()
    const pointer = { x: event.clientX, y: event.clientY }
    let next = stored
    let edge: Edge | undefined
    let moved = false
    const move = (sample: { clientX: number; clientY: number }) => {
      const dx = sample.clientX - pointer.x, dy = sample.clientY - pointer.y
      moved ||= Math.hypot(dx, dy) > 4
      if (!moved) return
      edge = resize ? stored.edge : sample.clientX < area.x + 32 ? 'left' :
        sample.clientX > area.x + area.width - 32 ? 'right' :
        sample.clientY < area.y + 32 ? 'top' :
        sample.clientY > area.y + area.height - 32 ? 'bottom' : undefined
      next = resize
        ? fit({ ...stored, width: stored.width + (stored.edge === 'right' ? -dx : dx),
          height: stored.height + (stored.edge === 'bottom' ? -dy : dy) }, bounds)
        : fit({ ...stored, edge: undefined, x: shown.x + dx, y: shown.y + dy }, bounds)
      setLayout(next)
      if (!resize) setHover(edge)
    }
    gesture.current = new PointerGestureSession({
      eventTarget: window, move,
      up(sample) {
        move(sample)
        gesture.current = null
        setHover(undefined)
        if (moved && !resize && edge && onDock && !stored.compact) {
          save({ ...next, edge: undefined, compact: false })
          onDock(edge)
        } else if (moved) save({ ...next, edge: resize ? stored.edge : edge })
        else if (stored.compact) save({ ...stored, compact: false })
      },
      cancel() { gesture.current = null; setHover(undefined); setLayout(layout) },
    }, { currentTarget: event.currentTarget, pointerId: event.pointerId, pointerType: event.pointerType })
  }

  const preview = hover && {
    left: hover === 'right' ? area.x + area.width * 0.75 : area.x,
    top: hover === 'bottom' ? area.y + area.height * 0.75 : area.y,
    width: hover === 'left' || hover === 'right' ? area.width * 0.25 : area.width,
    height: hover === 'top' || hover === 'bottom' ? area.height * 0.25 : area.height,
  }

  const content = <>
    {preview && <div aria-hidden="true" className="pointer-events-none fixed z-[74] border border-blue-400 bg-blue-500/25" style={preview} />}
    <section ref={root} tabIndex={-1} role={panel ? 'region' : 'dialog'} aria-modal={panel ? undefined : false} aria-label={label} data-viewport-cursor-block
      data-workbench-window={id} data-workbench-edge={shown.edge}
      className="fixed z-[75] flex min-w-0 flex-col overflow-hidden rounded-md border border-slate-600 bg-slate-900 text-slate-100 shadow-2xl focus:outline-none"
      style={{ left: shown.x, top: shown.y, width: shown.width, height: shown.height }}
      onPointerDown={event => { event.stopPropagation(); if (root.current) root.current.parentElement?.querySelectorAll<HTMLElement>('[data-workbench-window]').forEach(item => { item.style.zIndex = item === root.current ? '76' : '75' }) }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || gesture.current) return
        event.stopPropagation()
        onClose()
      }}>
      <div className={shown.compact ? 'hidden' : 'flex min-h-9 items-center gap-2 border-b border-slate-700 pl-3 pr-1'}>
        <button type="button" aria-label={'Move ' + label} title="Drag to move or dock · Arrow keys move · Home undocks"
          className="min-w-0 flex-1 cursor-grab touch-none truncate text-left text-xs font-semibold focus-visible:outline focus-visible:outline-sky-300"
          onPointerDown={event => begin(event, false)}
          onKeyDown={event => {
            const dx = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
            const dy = event.key === 'ArrowUp' ? -16 : event.key === 'ArrowDown' ? 16 : 0
            if (!dx && !dy && event.key !== 'Home') return
            event.preventDefault()
            save(fit({ ...stored, x: shown.x + dx, y: shown.y + dy, edge: undefined }, bounds))
          }}>{title}</button>
        {help}
        {compactable && <button type="button" aria-label={'Collapse ' + label} title="Collapse to an edge icon"
          className="rounded px-2 text-slate-300 hover:bg-slate-700" onClick={() => {
            const distances = [shown.x - area.x, area.x + area.width - shown.x - shown.width, shown.y - area.y, area.y + area.height - shown.y - shown.height]
            save({ ...stored, compact: true, edge: shown.edge ?? edges[distances.indexOf(Math.min(...distances))] })
          }}>−</button>}
        <button type="button" aria-label={'Close ' + label} className="rounded px-2 text-slate-300 hover:bg-slate-700" onClick={onClose}>×</button>
      </div>
      {shown.compact && <button type="button" className="h-full w-full cursor-grab touch-none hover:bg-slate-700"
        aria-label={'Expand ' + label} title={label} onPointerDown={event => begin(event, false)}
        onClick={event => { if (event.detail === 0) save({ ...stored, compact: false }) }}>{icon}</button>}
      <div className={shown.compact ? 'hidden' : panel ? 'min-h-0 flex-1 overflow-auto' : 'min-h-0 flex-1 overflow-auto p-4'}>{children}</div>
      {!shown.compact && <button type="button" aria-label={'Resize ' + label} title="Drag to resize · Arrow keys adjust width and height"
        className={`absolute touch-none px-1 text-slate-400 hover:text-white ${shown.edge === 'right' ? 'bottom-0 left-0 cursor-nesw-resize' : shown.edge === 'bottom' ? 'top-0 right-0 cursor-nesw-resize' : 'bottom-0 right-0 cursor-nwse-resize'}`}
        onPointerDown={event => begin(event, true)}
        onKeyDown={event => {
          const width = stored.width + (event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0)
          const height = stored.height + (event.key === 'ArrowUp' ? -16 : event.key === 'ArrowDown' ? 16 : 0)
          if (width === stored.width && height === stored.height) return
          event.preventDefault()
          save(fit({ ...stored, width, height }, bounds))
        }}>⌟</button>}
    </section>
  </>
  // The dock clips its panel bodies and can apply transforms while dragging.
  // Mount free windows at the document root to keep client coordinates stable.
  return ready ? createPortal(content, document.body) : content
}
