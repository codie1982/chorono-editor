'use client'
// ── WorkAreaOverlay (BL-11) ───────────────────────────────────────────────────
// Two draggable brackets that define a sub-range of the timeline — used by
// export and "Play work area" to limit which span is rendered. Sits inside
// the same scroll container as the ruler so it tracks zoom and pan.
//
// Default: no work area set → renders nothing. Use the toolbar button to
// initialize one covering the full duration, then drag handles in/out.

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession } from '@/components/canvas/interactions/PointerGestureSession'

type Range = readonly [inMs: number, outMs: number]
type Part = 'in' | 'out' | 'body'

interface Props {
  /** undefined → no work area set; component renders nothing. */
  inMs:  number | undefined
  outMs: number | undefined
  durationMs: number
  trackWidth: number
  msToScreenPx: (timeMs: number) => number
  clientXToMs:  (clientX: number) => number
  /** Commit a new (in, out) pair. Caller wraps in makeSetWorkAreaCmd for undo. */
  onChange: (nextIn: number, nextOut: number) => void
}

const HANDLE_W = 8
const TOP = 0 // sit on top of the ruler

/** Edit the work-area brackets or translate the whole range in Timeline ms.
 * Pointer movement only previews; release commits one pair, and cancellation
 * or a change to the source range discards the preview. */
export default function WorkAreaOverlay({
  inMs, outMs, durationMs, trackWidth, msToScreenPx, clientXToMs, onChange,
}: Props) {
  const drag = useRef<PointerGestureSession | null>(null)
  const [preview, setPreview] = useState<Range | null>(null)
  useEffect(() => {
    setPreview(null)
    return () => { drag.current?.dispose(); drag.current = null }
  }, [inMs, outMs, durationMs])
  const effectiveIn = preview?.[0] ?? inMs
  const effectiveOut = preview?.[1] ?? outMs

  /** Borrow the shared pointer scope for motion beyond the visible ruler. */
  function start(part: Part, event: PointerEvent) {
    const window = event.currentTarget.ownerDocument.defaultView
    if (event.button !== 0 || !window || drag.current || inMs == null || outMs == null) return
    event.preventDefault()
    event.stopPropagation()
    const initialMs = clientXToMs(event.clientX)
    const rangeAt = (clientX: number): Range => {
      const delta = clientXToMs(clientX) - initialMs
      const span = Math.min(1, outMs - inMs)
      if (part === 'in') return [Math.max(0, Math.min(outMs - span, inMs + delta)), outMs]
      if (part === 'out') return [inMs, Math.min(durationMs, Math.max(inMs + span, outMs + delta))]
      const boundedDelta = Math.max(-inMs, Math.min(durationMs - outMs, delta))
      return [inMs + boundedDelta, outMs + boundedDelta]
    }
    const clear = () => { drag.current = null; setPreview(null) }
    drag.current = new PointerGestureSession({
      eventTarget: window,
      move: sample => setPreview(rangeAt(sample.clientX)),
      up: sample => {
        const [nextIn, nextOut] = rangeAt(sample.clientX)
        clear()
        if (nextIn !== inMs || nextOut !== outMs) onChange(nextIn, nextOut)
      },
      cancel: clear,
    }, event)
  }

  if (effectiveIn == null || effectiveOut == null) return null

  const xIn  = msToScreenPx(effectiveIn)
  const xOut = msToScreenPx(effectiveOut)
  const width = Math.max(0, xOut - xIn)
  const handleLeft = (x: number) => Math.max(0, Math.min(x, trackWidth - HANDLE_W))

  return (
    <>
      {/* Shaded region between handles — sits above the ruler, semi-transparent
          so ticks underneath remain readable. */}
      <div
        className="absolute pointer-events-none z-10"
        style={{
          left: `${xIn}px`,
          width: `${width}px`,
          top: TOP,
          height: 24,
          background: 'linear-gradient(to bottom, rgba(56, 189, 248, 0.18), rgba(56, 189, 248, 0.08))',
          borderTop: '1px solid rgba(56, 189, 248, 0.6)',
          borderBottom: '1px solid rgba(56, 189, 248, 0.4)',
        }}
      />
      <button type="button" aria-label="Move work area" title="Drag to move the work area"
        className="absolute top-0 z-10 h-1.5 cursor-grab touch-none border-t border-sky-400/60 hover:bg-sky-400/60"
        style={{ left: xIn, width }} onPointerDown={event => start('body', event)} />

      {/* In handle — left bracket */}
      {xIn >= 0 && xIn <= trackWidth && <Handle
        x={handleLeft(xIn - HANDLE_W)}
        label="["
        tooltip={`Work area IN: ${Math.round(effectiveIn)}ms — drag to adjust`}
        onPointerDown={event => start('in', event)}
      />}

      {/* Out handle — right bracket */}
      {xOut >= 0 && xOut <= trackWidth && <Handle
        x={handleLeft(xOut)}
        label="]"
        tooltip={`Work area OUT: ${Math.round(effectiveOut)}ms — drag to adjust`}
        onPointerDown={event => start('out', event)}
      />}
    </>
  )
}

function Handle({
  x, label, tooltip, onPointerDown,
}: {
  x: number
  label: string
  tooltip: string
  onPointerDown: (e: React.PointerEvent) => void
}) {
  return (
    <div
      className="absolute bg-sky-600 hover:bg-sky-500 border border-sky-800 text-white text-[10px] font-mono font-bold flex items-center justify-center cursor-ew-resize z-20 rounded-sm"
      style={{ left: `${x}px`, width: `${HANDLE_W}px`, height: 22, top: TOP + 1 }}
      title={tooltip}
      onPointerDown={onPointerDown}
    >
      {label}
    </div>
  )
}
