'use client'
import { useEffect, useRef } from 'react'

interface Props {
  label: string
  value: number
  step: number
  min?: number
  max?: number
  integer?: boolean
  reset?: number
  pending?: boolean
  revision?: object
  preview(value?: number): void
  commit(value: number): void
  click(direction: 1 | -1): void
}

/** A single pointer owns both arrows. Stage the visible draft in the field
 * and release exactly one command. Distances are absolute CSS pixels from
 * pointer-down so even an integer field accumulates fractional Alt steps. */
export function NumericStepButtons({ label, value, step, min, max, integer, reset, pending, revision, preview, commit, click }: Props) {
  const drag = useRef<{ id: number; y: number; value: number; draft?: number }>()
  const suppress = useRef(false)
  const cancel = () => {
    if (!drag.current) return
    drag.current = undefined
    suppress.current = true
    preview()
  }
  useEffect(() => {
    cancel()
  }, [value, revision, label])
  return <>{([1, -1] as const).map(direction => {
    const up = direction === 1
    // A resettable arrow must still accept a context click at either limit.
    const limited = !pending && (up ? max !== undefined && value >= max : min !== undefined && value <= min)
    return <button disabled={limited && reset === undefined} key={direction} type="button" aria-label={(up ? 'Increase ' : 'Decrease ') + label}
      title={(up ? 'Increase' : 'Decrease') + ' · Drag vertically' + (reset === undefined ? '' : ' · Right-click to reset to ' + reset)}
      className="flex min-h-0 flex-1 cursor-ns-resize touch-none items-center justify-center text-gray-300 hover:bg-gray-700 focus-visible:outline focus-visible:outline-sky-400"
      onContextMenu={event => {
        event.preventDefault(); event.stopPropagation(); cancel()
        if (reset !== undefined) commit(reset)
      }}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        event.preventDefault(); event.stopPropagation()
        const target = event.currentTarget
        // Focus first so the other arrow's blur cannot cancel this new pointer.
        target.focus({ preventScroll: true })
        suppress.current = false
        drag.current = { id: event.pointerId, y: event.clientY, value }
        target.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        const start = drag.current
        if (!start || start.id !== event.pointerId) return
        const pixels = start.y - event.clientY
        if (Math.abs(pixels) < 3 && start.draft === undefined) return
        const raw = start.value + pixels * step * (event.shiftKey ? 10 : event.altKey ? 0.1 : 1)
        start.draft = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, integer ? Math.round(raw) : Number(raw.toPrecision(15))))
        preview(start.draft)
      }}
      onPointerUp={event => {
        const start = drag.current
        if (start?.id !== event.pointerId) return
        drag.current = undefined
        if (start.draft !== undefined) {
          suppress.current = true
          preview()
          commit(start.draft)
        }
      }}
      onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={cancel}
      onKeyDown={event => {
        if (event.key === 'Escape' && drag.current) { event.stopPropagation(); event.preventDefault(); cancel() }
      }}
      onClick={event => {
        event?.stopPropagation()
        if (!suppress.current || event?.detail === 0) click(direction)
        suppress.current = false
      }}>
      <svg aria-hidden="true" width="8" height="6" viewBox="0 0 8 6"><path d={up ? 'M1 4.5 4 1.5l3 3' : 'm1 1.5 3 3 3-3'} fill="none" stroke="currentColor" /></svg>
    </button>
  })}</>
}
