'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Track } from '@/lib/types'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { dopeTrackRange, type DopeTimeRange } from '@/lib/dope-sheet/timeOperations'

interface Props {
  track: Track
  durationMs: number
  stepMs: number
  label: string
  toX(timeMs: number): number
  toMs(clientX: number): number
  onApply(range: DopeTimeRange): void
  onChoose(range: DopeTimeRange): void
  disabled?: boolean
}

type Handle = 'start' | 'end' | 'move'

/** Three keyboard/pointer handles share one viewport range and stage only a guide;
 *  the owning editor validates and commits complete key histories on release. */
export function DopeSheetRangeBar({ track, durationMs, stepMs, label, toX, toMs, onApply, onChoose, disabled }: Props) {
  const base = dopeTrackRange(track)
  const owner = useRef<PointerGestureSession | null>(null)
  const [preview, setPreview] = useState<DopeTimeRange>()
  useEffect(() => () => owner.current?.dispose(), [track, disabled])
  if (!base || base[1] <= base[0]) return null
  const source = { startMs: base[0], endMs: base[1] }
  const shown = preview ?? source
  const remap = (handle: Handle, delta: number, bypass = false): DopeTimeRange => {
    const snap = (time: number) => !bypass && stepMs > 0 ? Math.round(time / stepMs) * stepMs : time
    if (handle === 'start') return { ...source, startMs: Math.min(source.endMs - .00001, Math.max(0, snap(source.startMs + delta))) }
    if (handle === 'end') return { ...source, endMs: Math.max(source.startMs + .00001, Math.min(durationMs, snap(source.endMs + delta))) }
    const shift = Math.min(durationMs - source.endMs, Math.max(-source.startMs, snap(source.startMs + delta) - source.startMs))
    return { startMs: source.startMs + shift, endMs: source.endMs + shift }
  }
  const begin = (event: PointerEvent<HTMLButtonElement>, handle: Handle) => {
    if (event.button !== 0 || disabled) return
    const win = event.currentTarget.ownerDocument.defaultView
    if (!win) return
    event.preventDefault(); event.stopPropagation()
    event.currentTarget.focus({ preventScroll: true })
    owner.current?.dispose()
    const x = event.clientX, time = toMs(x)
    const sample = (point: PointerGestureSample) => remap(handle, toMs(point.clientX) - time, point.metaKey || point.ctrlKey)
    owner.current = new PointerGestureSession({ eventTarget: win, move: point => setPreview(sample(point)),
      up: point => {
        setPreview(undefined); owner.current = null
        if (Math.abs(point.clientX - x) < 3) onChoose(source)
        else onApply(sample(point))
      },
      cancel: () => { setPreview(undefined); owner.current = null }, diagnostics: { owner: 'dope-sheet.track-range' },
    }, { pointerId: event.pointerId, currentTarget: event.currentTarget, button: event.button })
  }
  const bind = (handle: Handle, title: string) => ({
    type: 'button' as const, disabled, 'aria-label': `${title} ${label} range`, title: `${title} range · arrows adjust`,
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => begin(event, handle),
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => { if (event.detail === 0) onChoose(source) },
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault(); event.stopPropagation()
      onApply(remap(handle, (event.key === 'ArrowLeft' ? -1 : 1) * (stepMs || 1) * (event.shiftKey ? 10 : 1), event.metaKey || event.ctrlKey))
    },
  })
  const left = toX(shown.startMs), width = Math.max(12, toX(shown.endMs) - left)
  const handleClass = 'relative h-full w-2 shrink-0 rounded-sm bg-cyan-500 outline-offset-1 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50'
  return <div data-dope-track-range="" className="absolute top-1.5 z-10 flex h-4 px-0.5" style={{ left, width }}>
    <button {...bind('start', 'Scale start of')} className={`${handleClass} cursor-ew-resize`} />
    <button {...bind('move', 'Move')} className={`${handleClass} w-auto flex-1 cursor-grab bg-cyan-700`} />
    <button {...bind('end', 'Scale end of')} className={`${handleClass} cursor-ew-resize`} />
  </div>
}
