'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { MaterialGraphPoint } from '@/lib/model3d/material/materialGraph'

export interface MaterialGraphCamera extends MaterialGraphPoint { zoom: number }
export interface MaterialGraphRect extends MaterialGraphPoint { width: number; height: number }
const initialCamera: MaterialGraphCamera = { x: 0, y: 0, zoom: 1 }
const maximumZoom = 2.5

/** Own view-only graph navigation and one captured pointer at a time. Camera
 * offsets are viewport CSS pixels. Gesture callbacks receive screen deltas;
 * callers divide by zoom when they edit saved graph coordinates. */
export function useMaterialGraphNavigation(memory: Map<string, MaterialGraphCamera>, key: string) {
  const viewport = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState(() => memory.get(key) ?? initialCamera)
  const current = useRef(camera)
  const gesture = useRef<PointerGestureSession | null>(null)
  const [panning, setPanning] = useState(false)
  const change = useCallback((next: MaterialGraphCamera) => {
    current.current = next
    memory.set(key, next)
    setCamera(next)
  }, [key, memory])

  /** Zoom around a point in the graph viewport, preserving the graph coordinate under it. */
  const zoom = useCallback((factor: number, anchor?: MaterialGraphPoint) => {
    const host = viewport.current
    if (!host || gesture.current) return
    const previous = current.current
    const point = anchor ?? { x: host.clientWidth / 2, y: host.clientHeight / 2 }
    const scale = Math.max(Math.min(.05, previous.zoom), Math.min(maximumZoom, previous.zoom * factor))
    const ratio = scale / previous.zoom
    change({ x: point.x + (previous.x - point.x) * ratio, y: point.y + (previous.y - point.y) * ratio, zoom: scale })
  }, [change])

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    /** Handle graph wheel input locally. Horizontal or Shift wheel pans, vertical wheel and pinch zoom. */
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (gesture.current) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1
      if (!event.ctrlKey && (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))) {
        const previous = current.current
        change({ ...previous, x: previous.x - (event.deltaX || event.deltaY) * unit })
      } else {
        const bounds = element.getBoundingClientRect()
        const delta = Math.max(-280, Math.min(280, event.deltaY * unit))
        zoom(Math.exp(-delta * .002), { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
      }
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => { element.removeEventListener('wheel', wheel); gesture.current?.dispose(); gesture.current = null }
  }, [change, zoom])

  /** Keep click selection distinct from dragging and reuse native capture's
   * release, lost-pointer and Escape handling. Disconnected components release capture. */
  const start = (event: PointerEvent<HTMLElement>, move: (delta: MaterialGraphPoint) => void,
    commit: (delta?: MaterialGraphPoint) => void, cancel: () => void) => {
    if (gesture.current || !event.isPrimary) return
    event.preventDefault()
    const origin = { x: event.clientX, y: event.clientY }
    let moved = false
    /** Apply a three-pixel drag threshold without accumulating pointer error. */
    const offset = ({ clientX, clientY }: PointerGestureSample) => {
      const delta = { x: clientX - origin.x, y: clientY - origin.y }
      moved ||= Math.hypot(delta.x, delta.y) >= 3
      return moved ? delta : undefined
    }
    gesture.current = new PointerGestureSession({
      eventTarget: event.currentTarget.ownerDocument.defaultView ?? window,
      move: sample => { const delta = offset(sample); if (delta) move(delta) },
      up: sample => { gesture.current = null; commit(offset(sample)) },
      cancel: () => { gesture.current = null; cancel() },
      diagnostics: { owner: 'model3d.material-graph' },
    }, event)
  }

  /** Pan from empty space or with the middle button over any graph content. */
  const startPan = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 1 && (event.button !== 0 || event.ctrlKey || (event.target as Element).closest('article'))) return
    const origin = current.current
    /** Apply a screen-pixel pan relative to the captured view. */
    const update = (delta: MaterialGraphPoint) => change({ ...origin, x: origin.x + delta.x, y: origin.y + delta.y })
    start(event, delta => { setPanning(true); update(delta) }, delta => {
      if (delta) update(delta)
      setPanning(false)
    }, () => { change(origin); setPanning(false) })
  }

  /** Center all node rectangles with a fixed screen-space margin. A large graph
   * may fit below the manual zoom floor and can immediately be zoomed back in. */
  const fit = (cards: readonly MaterialGraphRect[]) => {
    const host = viewport.current
    if (!host || !cards.length || gesture.current) return
    const left = Math.min(...cards.map(card => card.x)), top = Math.min(...cards.map(card => card.y))
    const right = Math.max(...cards.map(card => card.x + card.width)), bottom = Math.max(...cards.map(card => card.y + card.height))
    const zoom = Math.min(1, Math.max(1, host.clientWidth - 28) / Math.max(1, right - left), Math.max(1, host.clientHeight - 28) / Math.max(1, bottom - top))
    change({ x: (host.clientWidth - (left + right) * zoom) / 2, y: (host.clientHeight - (top + bottom) * zoom) / 2, zoom })
  }

  /** Restore the automatic origin and readable 100% scale. */
  const reset = () => { if (!gesture.current) change(initialCamera) }
  /** Nudge the camera in viewport pixels for focused graph keyboard navigation. */
  const pan = (dx: number, dy: number) => {
    const before = current.current
    if (!gesture.current) change({ ...before, x: before.x + dx, y: before.y + dy })
  }
  /** Reveal keyboard-focused graph controls even when the transformed canvas is clipped. */
  const reveal = (target: HTMLElement) => {
    const host = viewport.current
    if (!host || target === host || !target.matches(':focus-visible')) return
    const bounds = host.getBoundingClientRect(), rect = target.getBoundingClientRect()
    const dx = rect.left < bounds.left + 6 ? bounds.left + 6 - rect.left : Math.min(0, bounds.right - 6 - rect.right)
    const dy = rect.top < bounds.top + 6 ? bounds.top + 6 - rect.top : Math.min(0, bounds.bottom - 6 - rect.bottom)
    if (dx || dy) pan(dx, dy)
  }
  return { viewport, camera, current, panning, start, startPan, fit, reset, pan, zoom, reveal }
}
