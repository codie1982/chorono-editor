'use client'
import { useMemo, useRef } from 'react'
import { MAX_TIMELINE_ZOOM } from '@/lib/timeline/viewport'
import type { Timeline } from '@/lib/types'

/**
 * Compact overview band shown beneath the layer list. Displays:
 *   - The full duration of the timeline scaled to the panel's width
 *   - A white viewport rectangle showing which range is currently visible
 *   - Aggregated keyframe density (small dots) so the user can spot where
 *     animation activity is concentrated
 *   - The playhead position as a red tick
 *
 * Click anywhere to recenter the viewport at that time.
 * Drag the viewport rect to pan or its two handles to resize the time range.
 */
interface Props {
  durationMs:     number
  currentTimeMs:  number
  timeline:       Timeline | null
  scrollLeftPx:   number
  totalContentPx: number
  trackWidth:     number
  /** Update the main scroll position so a particular ms is centered. */
  setScrollLeftPx: (px: number) => void
  /** Optional seek on minimap click (defaults to scroll only). */
  onSeek?:        (ms: number) => void
  labelColWidth?: number
  setVisibleRange?: (start: number, end: number) => void
}

const HEIGHT = 24

export default function TimelineMinimap({
  durationMs, currentTimeMs, timeline,
  scrollLeftPx, totalContentPx, trackWidth,
  setScrollLeftPx, onSeek, labelColWidth = 240, setVisibleRange,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startClientX: number; startScroll: number; start: number; end: number; width: number; edge?: 'start' | 'end' } | null>(null)

  // Density buckets — one count per ~3px so we can render a sparse strip.
  const densityBuckets = useMemo(() => {
    const buckets = 200
    const counts = new Array(buckets).fill(0) as number[]
    if (!timeline) return counts
    for (const tr of timeline.tracks) {
      for (const kf of tr.keyframes) {
        const idx = Math.floor((kf.timeMs / Math.max(1, durationMs)) * buckets)
        if (idx >= 0 && idx < buckets) counts[idx]++
      }
    }
    return counts
  }, [timeline, durationMs])

  const maxCount = Math.max(1, ...densityBuckets)

  // Viewport rect in minimap coords.
  const viewStartFrac = totalContentPx > 0 ? scrollLeftPx / totalContentPx : 0
  const viewEndFrac   = totalContentPx > 0
    ? Math.min(1, (scrollLeftPx + trackWidth) / totalContentPx)
    : 1
  const playFrac      = currentTimeMs / Math.max(1, durationMs)

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !ref.current) return
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    const rect = ref.current.getBoundingClientRect()
    if (rect.width <= 0) return
    const clickFrac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const edge = (e.target as HTMLElement).closest<HTMLElement>('[data-minimap-edge]')?.dataset.minimapEdge as 'start' | 'end' | undefined
    const clickMs   = clickFrac * durationMs

    // Hit the viewport rect → start a pan drag. Otherwise → recenter immediately.
    const inViewport = clickFrac >= viewStartFrac && clickFrac <= viewEndFrac
    if (inViewport || edge) {
      dragRef.current = { startClientX: e.clientX, startScroll: scrollLeftPx,
        start: viewStartFrac, end: viewEndFrac, width: rect.width, edge }
    } else {
      // Center the viewport on the clicked point.
      const newScroll = Math.max(0, Math.min(
        Math.max(0, totalContentPx - trackWidth),
        clickFrac * totalContentPx - trackWidth / 2,
      ))
      setScrollLeftPx(newScroll)
      if (onSeek) onSeek(Math.max(0, Math.min(durationMs, clickMs)))
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || !ref.current) return
    const delta = (e.clientX - d.startClientX) / d.width
    if (d.edge && setVisibleRange) {
      const minSpan = 1 / MAX_TIMELINE_ZOOM
      const start = d.edge === 'start' ? Math.max(0, Math.min(d.end - minSpan, d.start + delta)) : d.start
      const end = d.edge === 'end' ? Math.min(1, Math.max(d.start + minSpan, d.end + delta)) : d.end
      setVisibleRange(start, end)
      return
    }
    setScrollLeftPx(Math.max(0, Math.min(
      Math.max(0, totalContentPx - trackWidth), d.startScroll + delta * totalContentPx,
    )))
  }

  const onPointerUp = () => { dragRef.current = null }

  return (
    <div className="flex border-t border-gray-800 shrink-0 bg-gray-950/70" style={{ height: HEIGHT }}>
      <div className="shrink-0 border-r border-gray-800 flex items-center px-2" style={{ width: labelColWidth }}>
        <span className="text-[9px] uppercase tracking-wider text-gray-600 font-semibold">Mini</span>
      </div>
      <div
        ref={ref}
        className="flex-1 min-w-0 relative overflow-hidden cursor-pointer select-none"
        aria-label="Timeline overview"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {/* Density dots */}
        {densityBuckets.map((c, i) => c === 0 ? null : (
          <div
            key={i}
            className="absolute bg-yellow-500/70"
            style={{
              left: `${(i / densityBuckets.length) * 100}%`,
              bottom: 2,
              width: `${100 / densityBuckets.length}%`,
              height: `${4 + (c / maxCount) * 12}px`,
              borderRadius: 1,
            }}
          />
        ))}
        {/* Viewport rect */}
        <div
          className="absolute top-0.5 bottom-0.5 border border-white/60 bg-white/10
                     pointer-events-none rounded-sm"
          style={{
            left:  `${viewStartFrac * 100}%`,
            width: `${(viewEndFrac - viewStartFrac) * 100}%`,
          }}
        />
        {setVisibleRange && (['start', 'end'] as const).map(edge => <div
          key={edge} role="slider" tabIndex={0} aria-label={`Resize timeline view ${edge}`}
          aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={100 * (edge === 'start' ? viewStartFrac : viewEndFrac)}
          data-minimap-edge={edge}
          className="absolute top-0 bottom-0 cursor-ew-resize z-10 hover:bg-blue-400/40 focus-visible:bg-blue-400/40"
          style={{
            left: `${100 * (edge === 'start' ? viewStartFrac : viewEndFrac)}%`,
            width: `min(12px, ${(viewEndFrac - viewStartFrac) * 100 / 3}%)`,
            transform: edge === 'end' ? 'translateX(-100%)' : undefined,
          }}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            const delta = (event.key === 'ArrowRight' ? 1 : -1) * .01
            const start = edge === 'start' ? Math.max(0, Math.min(viewEndFrac - 1 / MAX_TIMELINE_ZOOM, viewStartFrac + delta)) : viewStartFrac
            const end = edge === 'end' ? Math.min(1, Math.max(viewStartFrac + 1 / MAX_TIMELINE_ZOOM, viewEndFrac + delta)) : viewEndFrac
            setVisibleRange(start, end)
          }}
        />)}
        {/* Playhead */}
        {playFrac >= 0 && playFrac <= 1 && <div
          data-minimap-playhead=""
          className="absolute top-0 bottom-0 w-px bg-red-500 pointer-events-none"
          style={{ left: `min(calc(100% - 1px), ${playFrac * 100}%)` }}
        />}
      </div>
    </div>
  )
}
