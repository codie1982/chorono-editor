'use client'

import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { clamp } from '@/lib/canvas/math/coordinateMath'
import { PointerGestureSession } from '../interactions/PointerGestureSession'

type Point = { x: number; y: number }
type Bounds = Point & { width: number; height: number }

const margin = 8
const panelWidth = 198
const panelHeight = 310
const dragThreshold = 5
const directions: Partial<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
}

/** Keep the measured panel, including its header, reachable in client pixels. */
function fitPanel(point: Point, area: Bounds, width: number, height: number): Point {
  return {
    x: clamp(point.x, area.x + margin, Math.max(area.x + margin, area.x + area.width - width - margin)),
    y: clamp(point.y, area.y + margin, Math.max(area.y + margin, area.y + area.height - height - margin)),
  }
}

/** Window chrome for the selected layer's appearance editor. It follows the
 * selection until placed by the user. Position and dismissal are workspace UI
 * state shared across selections and never enter scene or Undo data. A primary
 * release under 5 CSS px closes the panel. A drag is latched at the threshold
 * until release, and cancellation restores the previous placement. Closing
 * returns to the automatic anchor shared by the panel and the reopen button. */
export function QuickAppearanceWindow({ title, wide, bounds, zoom, viewport, canvas, closed, onClosedChange, children }: {
  title: string; wide?: boolean; bounds?: Bounds | null; zoom: number
  viewport: RefObject<HTMLDivElement>; canvas: RefObject<HTMLCanvasElement>
  closed: boolean; onClosedChange(closed: boolean): void; children: ReactNode
}) {
  const panel = useRef<HTMLElement>(null)
  const grip = useRef<HTMLButtonElement>(null)
  const reopen = useRef<HTMLButtonElement>(null)
  const previousClosed = useRef(closed)
  const session = useRef<PointerGestureSession | null>(null)
  const [position, setPosition] = useState<Point | null>(null)
  const [height, setHeight] = useState(0)
  const area = bounds && viewport.current?.getBoundingClientRect()
  const artboard = bounds && canvas.current?.getBoundingClientRect()
  const host = viewport.current?.closest('[data-fullscreen-canvas], [data-desktop-ui]') ?? viewport.current?.ownerDocument.body
  const available = !!(bounds && area && artboard && host)
  const visible = available && !closed

  useLayoutEffect(() => {
    if (!visible || !panel.current) return
    const element = panel.current
    const measure = () => setHeight(element.getBoundingClientRect().height)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(element)
    return () => {
      observer.disconnect()
      session.current?.dispose()
      session.current = null
    }
  }, [visible, host])
  useLayoutEffect(() => {
    if (closed === previousClosed.current) return
    previousClosed.current = closed
    const target = closed ? reopen.current : grip.current
    target?.focus({ preventScroll: true })
  }, [closed, available])

  if (!available || !bounds || !area || !artboard || !host) return null

  const document = host.ownerDocument
  const screen = { x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }
  const width = Math.min(wide ? 280 : panelWidth, Math.max(0, area.width - 2 * margin))
  const automaticHeight = Math.min(panelHeight, Math.max(32, area.height - 56))
  const maxHeight = position ? Math.min(panelHeight, screen.height - 2 * margin) : automaticHeight
  const measuredHeight = Math.min(height || maxHeight, maxHeight)
  const right = artboard.left + (bounds.x + bounds.width) * zoom + 10
  const automaticPlacement = fitPanel({
    x: right + width <= area.right - margin ? right : artboard.left + bounds.x * zoom - width - 10,
    y: artboard.top + bounds.y * zoom,
  }, { x: area.left, y: area.top, width: area.width, height: area.height - 35 }, width, Math.min(height || automaticHeight, automaticHeight))

  const close = () => {
    setPosition(null)
    onClosedChange(true)
  }
  if (closed) return createPortal(<button ref={reopen} type="button" data-viewport-cursor-block
    className="quick-appearance-reopen" aria-label="Show quick appearance" title="Show quick appearance"
    style={{ left: automaticPlacement.x, top: automaticPlacement.y }}
    onPointerDown={event => event.stopPropagation()}
    onClick={() => onClosedChange(false)}>
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
      <rect x="2.5" y="3.5" width="11" height="9" rx="1.5"/><path d="M3 6h10M7 9h3m-1.5-1.5v3"/>
    </svg>
  </button>, host)

  const placement = position ? fitPanel(position, screen, width, measuredHeight) : automaticPlacement

  /** Borrow the shared native pointer owner. Track the drag in window pixels
   * so crossing an editor dock or leaving the button still delivers release. */
  function start(event: PointerEvent<HTMLButtonElement>) {
    const startBox = panel.current?.getBoundingClientRect(), window = document.defaultView
    if (!startBox || !window || session.current || event.button !== 0 || event.ctrlKey) return
    const { clientX, clientY } = event
    const initial = position
    let dragged = false
    const move = (sample: { clientX: number; clientY: number }) => {
      const dx = sample.clientX - clientX, dy = sample.clientY - clientY
      dragged ||= Math.hypot(dx, dy) >= dragThreshold
      if (dragged) setPosition(fitPanel({ x: startBox.left + dx, y: startBox.top + dy }, {
        x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
      }, startBox.width, panel.current?.offsetHeight ?? startBox.height))
    }
    session.current = new PointerGestureSession({
      eventTarget: window, move,
      up: sample => { move(sample); session.current = null; if (!dragged) close() },
      cancel: () => { session.current = null; if (dragged) setPosition(initial) },
    }, { currentTarget: event.currentTarget, pointerId: event.pointerId, pointerType: event.pointerType })
  }

  return createPortal(<aside ref={panel} aria-label="Quick appearance" data-viewport-cursor-block className="desktop-quick-appearance"
    style={{ width, left: placement.x, top: placement.y, maxHeight }}
    onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
    onContextMenu={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
    <header className="quick-appearance-header">
      <h3>{title}</h3>
      <button ref={grip} type="button" className="quick-appearance-grip" aria-label="Move or close appearance panel"
        title="Drag to move · Click to close · Right-click or Home to reset · Arrow keys to move"
        onPointerDown={start}
        onClick={event => { if (event.detail === 0) close() }}
        onContextMenu={event => {
          event.preventDefault(); event.stopPropagation()
          session.current?.dispose(); session.current = null
          setPosition(null)
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && event.defaultPrevented) event.stopPropagation()
          const direction = directions[event.key]
          if (!direction && event.key !== 'Home') return
          event.preventDefault(); event.stopPropagation()
          const step = event.shiftKey ? 48 : 12
          setPosition(direction ? fitPanel({
            x: placement.x + direction.x * step, y: placement.y + direction.y * step,
          }, screen, width, measuredHeight) : null)
        }}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
          <path d="M3 4h2v2H3zm3 0h2v2H6zm3 0h2v2H9zM3 8h2v2H3zm3 0h2v2H6zm3 0h2v2H9z"/>
        </svg>
      </button>
    </header>
    <div className="quick-appearance-fields">{children}</div>
  </aside>, host)
}
