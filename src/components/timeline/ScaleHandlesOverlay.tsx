'use client'

import { useRef, useState, useCallback, useEffect, type PointerEvent } from 'react'

type Edge = 'start' | 'end'
type Gesture = { pointerId: number; edge: Edge; pivot: number; original: number; pointerStart: number; handle: HTMLButtonElement; onBlur(): void }

interface Props {
  minMs: number
  maxMs: number
  msToScreenPx(timeMs: number): number
  clientXToMs(clientX: number): number
  durationMs: number
  /** Group labels also distinguish the lane control from the selection above the ruler. */
  group?: string
  groupWidth?: number
  onMoveSelection?(event: PointerEvent<HTMLButtonElement>): void
  onBegin(): boolean
  onCancel(): void
  onPreview(pivotMs: number, factor: number): void
  onApply(pivotMs: number, factor: number): void
}

/** Resize a time span around its opposite edge. Pointer deltas are measured in
 * milliseconds so offset grip visuals and initial hit position never jump.
 * The caller owns the source transaction. Escape, blur, lost capture and
 * unmount roll back the preview. Arrow keys move the edge by 1% of the span. */
export default function ScaleHandlesOverlay({
  minMs, maxMs, msToScreenPx, clientXToMs, durationMs, group, groupWidth, onMoveSelection, onBegin, onCancel, onPreview, onApply,
}: Props) {
  const drag = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<{ edge: Edge; ms: number; factor: number } | null>(null)
  /** Release the pointer and the current window's blur listener together. */
  const finish = useCallback(() => {
    const active = drag.current
    if (!active) return null
    drag.current = null
    active.handle.ownerDocument.defaultView?.removeEventListener('blur', active.onBlur)
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId)
    setPreview(null)
    return active
  }, [])
  const cancel = useCallback(() => { if (finish()) onCancel() }, [finish, onCancel])
  useEffect(() => cancel, [minMs, maxMs, cancel])

  if (maxMs <= minMs) return null
  const span = maxMs - minMs
  const minX = msToScreenPx(preview?.edge === 'start' ? preview.ms : minMs)
  const maxX = msToScreenPx(preview?.edge === 'end' ? preview.ms : maxMs)
  const top = group ? 1 : 10

  /** Keep the moving edge in the timeline without passing the fixed edge. */
  const boundEdge = (edge: Edge, pivot: number, time: number) => {
    const minSpan = Math.min(span, 1)
    return edge === 'start' ? Math.max(0, Math.min(pivot - minSpan, time))
      : Math.min(durationMs, Math.max(pivot + minSpan, time))
  }

  /** Both grips share the same screen projection and source lifecycle. */
  const grip = (edge: Edge, x: number) => {
    const pivot = edge === 'start' ? maxMs : minMs, original = edge === 'start' ? minMs : maxMs
    const label = `Scale ${group ?? 'selection'} ${edge}`
    if (groupWidth != null && (x < -6 || x > groupWidth + 6)) return null
    const offset = x + (group ? edge === 'start' ? -6 : 6 : 0) - 4
    const left = groupWidth == null ? offset : Math.max(0, Math.min(groupWidth - 8, offset))
    return <button type="button" data-key-scale-edge={edge} aria-label={label}
      title={`${label} · drag or use the arrow keys`}
      className={`absolute z-30 flex cursor-ew-resize touch-none items-center justify-center rounded-sm border
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-white
        ${group ? 'pointer-events-auto border-sky-200 bg-blue-800 text-sky-100 hover:bg-blue-500' : 'border-amber-700 bg-amber-500 text-gray-900 hover:bg-amber-400'} text-[8px] leading-none`}
      style={{ left, width: 8, height: group ? 10 : 14, top }}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        event.preventDefault(); event.stopPropagation()
        if (!onBegin()) return
        event.currentTarget.focus({ preventScroll: true })
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { edge, pivot, original, pointerId: event.pointerId,
          pointerStart: clientXToMs(event.clientX), handle: event.currentTarget, onBlur: cancel }
        event.currentTarget.ownerDocument.defaultView?.addEventListener('blur', cancel)
      }}
      onPointerMove={event => {
        const active = drag.current
        if (active?.pointerId !== event.pointerId) return
        const ms = boundEdge(active.edge, active.pivot, active.original + clientXToMs(event.clientX) - active.pointerStart)
        const factor = Math.abs(ms - active.pivot) / span
        setPreview({ edge: active.edge, ms, factor })
        onPreview(active.pivot, factor)
      }}
      onPointerUp={event => {
        const active = drag.current
        if (active?.pointerId !== event.pointerId) return
        event.stopPropagation()
        const ms = boundEdge(active.edge, active.pivot, active.original + clientXToMs(event.clientX) - active.pointerStart)
        finish()
        if (Math.abs(ms - active.original) > .001) onApply(active.pivot, Math.abs(ms - active.pivot) / span)
        else onCancel()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={event => {
        if (event.key === 'Escape' && drag.current) {
          event.preventDefault(); event.stopPropagation(); cancel()
          return
        }
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || drag.current) return
        event.preventDefault(); event.stopPropagation()
        const ms = boundEdge(edge, pivot, original + span * (event.key === 'ArrowRight' ? .01 : -.01))
        if (ms !== original && onBegin()) onApply(pivot, Math.abs(ms - pivot) / span)
      }}>
      {group ? '│' : edge === 'start' ? '◀' : '▶'}
    </button>
  }
  return <>
    {!group && onMoveSelection && <button type="button" aria-label="Move selected key range"
      title="Drag to move selected keys"
      className="absolute bottom-0 z-20 h-2 cursor-grab touch-none border-y border-amber-400/60 bg-amber-500/40 hover:bg-amber-500/70"
      onPointerDown={onMoveSelection} style={{ left: minX, width: Math.max(0, maxX - minX) }} />}
    {grip('start', minX)}
    {grip('end', maxX)}
    {preview && <output className="pointer-events-none absolute z-30 whitespace-nowrap rounded border border-slate-500 bg-slate-900 px-1 font-mono text-[9px] text-slate-100"
      style={{ left: (minX + maxX) / 2, top: group ? 0 : 10, transform: 'translateX(-50%)' }}>{(preview.factor * 100).toFixed(0)}%</output>}
  </>
}
