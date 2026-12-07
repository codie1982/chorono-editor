'use client'
import { useState, useRef, useCallback, useLayoutEffect, type RefObject } from 'react'
import { clientXToMs, msToPixel, pixelToMs } from '@/lib/timeline/coordinates'
import { anchoredTimelineScroll, clampTimelineScroll, clampTimelineZoom, timelineRangeViewport } from '@/lib/timeline/viewport'

interface ViewportReturn {
  /** Ref to attach to the scrollable track area container */
  trackAreaRef: React.MutableRefObject<HTMLDivElement | null>
  zoomFactor: number
  scrollLeftPx: number
  /** Measured width of the track area in CSS pixels */
  trackWidth: number
  /** Full zoomed content width: trackWidth * zoomFactor */
  totalContentPx: number
  /** Max scroll position (totalContentPx - trackWidth, clamped to 0) */
  maxScrollPx: number
  /** Visible time range in ms */
  visibleStartMs: number
  visibleEndMs: number
  /** Legacy ruler wheel panning for a viewport without a 2D lane surface. */
  onWheel: (e: React.WheelEvent<HTMLDivElement>) => void
  setScrollLeftPx: (px: number) => void
  setZoomFactor: (zoom: number) => void
  setVisibleRange: (start: number, end: number) => void
  /** Convert pointer clientX to a snapped/clamped timeMs */
  clientXToMs: (clientX: number) => number
  /** Convert a timeMs to a screen-relative pixel offset (subtracts scroll) */
  msToScreenPx: (timeMs: number) => number
}

/**
 * Viewport state for one timeline area: zoom factor + pixel scroll.
 *
 * Width and scroll are CSS pixels. The optional 2D lane surface enables
 * native modifier-wheel gestures for both ruler and lanes. Zoom and scroll
 * change in one state update, so queued wheel events keep the same anchor.
 */
export function useTimelineViewport(durationMs: number, lanes?: RefObject<HTMLDivElement>): ViewportReturn {
  const trackAreaRef = useRef<HTMLDivElement | null>(null)
  const [{ zoomFactor, rawScrollLeftPx }, setViewport] = useState({ zoomFactor: 1, rawScrollLeftPx: 0 })
  const [trackWidth,   setTrackWidth]   = useState(0)

  // ── Measure container width on mount + resize ────────────────────────────
  useLayoutEffect(() => {
    const el = trackAreaRef.current
    if (!el) return
    const measure = () => setTrackWidth(el.getBoundingClientRect().width)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ── Derived viewport values ──────────────────────────────────────────────
  const totalContentPx = trackWidth * zoomFactor
  const maxScrollPx    = Math.max(0, totalContentPx - trackWidth)
  // Derive the valid offset immediately; no frame may render beyond the new
  // content after a zoom/resize. Persist it once a measured width is available.
  const scrollLeftPx = clampTimelineScroll(rawScrollLeftPx, trackWidth, zoomFactor)
  useLayoutEffect(() => {
    if (trackWidth > 0 && rawScrollLeftPx !== scrollLeftPx) {
      setViewport(current => ({ ...current, rawScrollLeftPx: clampTimelineScroll(current.rawScrollLeftPx, trackWidth, current.zoomFactor) }))
    }
  }, [rawScrollLeftPx, scrollLeftPx, trackWidth])
  const setScrollLeftPx = useCallback((px: number) => {
    setViewport(current => ({ ...current, rawScrollLeftPx: clampTimelineScroll(px, trackWidth, current.zoomFactor) }))
  }, [trackWidth])
  const setZoomFactor = useCallback((zoom: number) => {
    const next = clampTimelineZoom(zoom)
    setViewport(current => ({ zoomFactor: next, rawScrollLeftPx: clampTimelineScroll(current.rawScrollLeftPx, trackWidth, next) }))
  }, [trackWidth])
  const setVisibleRange = useCallback((start: number, end: number) => {
    setViewport(timelineRangeViewport(start, end, trackWidth))
  }, [trackWidth])
  const visibleStartMs = pixelToMs(scrollLeftPx,                durationMs, zoomFactor, trackWidth)
  const visibleEndMs   = pixelToMs(scrollLeftPx + trackWidth,   durationMs, zoomFactor, trackWidth)

  /** Move the visible window by a CSS-pixel wheel distance, with edge bounds. */
  const panWheel = useCallback((deltaPx: number) => {
    if (!deltaPx) return
    setViewport(current => ({ ...current,
      rawScrollLeftPx: clampTimelineScroll(current.rawScrollLeftPx + deltaPx, trackWidth, current.zoomFactor) }))
  }, [trackWidth])
  const onWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    panWheel(e.shiftKey ? e.deltaY : e.deltaX || e.deltaY)
  }, [panWheel])

  useLayoutEffect(() => {
    const ruler = trackAreaRef.current, laneArea = lanes?.current
    if (!ruler || !laneArea) return
    /** Intercept zoom only in the time column. Plain rows still scroll
     * vertically; Cmd/Ctrl takes priority over the Shift pan gesture. */
    const wheel = (event: WheelEvent) => {
      const bounds = ruler.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || trackWidth <= 0) return
      const zooming = event.metaKey || event.ctrlKey
      if (!zooming && !event.shiftKey && event.currentTarget !== ruler) return
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? trackWidth : 1
      const delta = units * (zooming ? event.deltaY || event.deltaX : event.deltaX || event.deltaY)
      if (!Number.isFinite(delta) || !delta) return
      event.preventDefault()
      if (!zooming) { panWheel(delta); return }
      const anchor = event.clientX - bounds.left
      const factor = Math.exp(-Math.max(-240, Math.min(240, delta)) / 240)
      setViewport(current => {
        const next = clampTimelineZoom(current.zoomFactor * factor)
        return { zoomFactor: next,
          rawScrollLeftPx: anchoredTimelineScroll(current.rawScrollLeftPx, trackWidth, current.zoomFactor, next, anchor) }
      })
    }
    ruler.addEventListener('wheel', wheel, { passive: false })
    laneArea.addEventListener('wheel', wheel, { passive: false })
    return () => { ruler.removeEventListener('wheel', wheel); laneArea.removeEventListener('wheel', wheel) }
  }, [lanes, panWheel, trackWidth])

  // ── Helpers for components ────────────────────────────────────────────────
  const clientXToMsHelper = useCallback((clientX: number): number => {
    const el = trackAreaRef.current
    if (!el) return 0
    return clientXToMs(clientX, el.getBoundingClientRect().left, scrollLeftPx, durationMs, zoomFactor, trackWidth)
  }, [scrollLeftPx, durationMs, zoomFactor, trackWidth])

  const msToScreenPx = useCallback((timeMs: number): number => {
    return msToPixel(timeMs, durationMs, zoomFactor, trackWidth) - scrollLeftPx
  }, [durationMs, zoomFactor, trackWidth, scrollLeftPx])

  return {
    trackAreaRef,
    zoomFactor, scrollLeftPx, trackWidth, totalContentPx, maxScrollPx,
    visibleStartMs, visibleEndMs,
    onWheel,
    setScrollLeftPx, setZoomFactor, setVisibleRange,
    clientXToMs: clientXToMsHelper,
    msToScreenPx,
  }
}
