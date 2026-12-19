'use client'
import { identifiedGradient } from '@/lib/paint/gradientChannels'
import { useEffect, useRef, useState } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { GradientFill } from '@/lib/types'
import { useSetGradientPreview } from './GradientPreview'
import { clampGradientOffset, gradientStopColor, orderedGradientStops } from '@/lib/paint/gradientStops'

type Point = { x: number; y: number }
type Handle = { kind: 'stop' | 'midpoint'; index: number; offset: number; start: number; end: number; color?: string }
type Drag = { handle: Handle; source: GradientFill; last: number; offset: number; x: number; y: number; moved: boolean }

/** Drag the same source color-stop and midpoint handles on a straight ramp or
 * a viewport guide. Mappers borrow CSS client coordinates and return normalized
 * ramp positions. Circular guides unwrap across their seam during a gesture.
 * Drafts are transient until release. The captured pointer, arrows and Delete
 * all deliver a single immutable source update per edit. */
export function GradientStopsOverlay({ gradient, pointAt, clientOffset, circular, onChange, preview, onPreview, onSelect, selectedStop }: {
  gradient: GradientFill
  pointAt(offset: number): Point
  clientOffset(x: number, y: number): number
  circular?: boolean
  onChange(gradient: GradientFill): void
  preview?: GradientFill
  onPreview?(gradient: GradientFill | null): void
  onSelect?(index: number | null): void
  selectedStop?: number | null
}) {
  const drag = useRef<Drag | null>(null)
  const captureTarget = useRef<SVGGElement>(null)
  const session = useRef<PointerGestureSession | null>(null)
  const latest = useRef({ gradient, onChange })
  latest.current = { gradient, onChange }
  const [draft, setDraft] = useState<GradientFill | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const setPreview = useSetGradientPreview()
  useEffect(() => () => {
    session.current?.cancel('pointercancel')
    setPreview(gradient, null)
  }, [gradient, setPreview])
  const source = drag.current?.source === gradient ? draft ?? gradient : preview ?? gradient
  const stops = orderedGradientStops(source)
  const midpoints = stops.flatMap((stop, index): Handle[] => {
    const next = stops[index + 1]
    if (!next || next.offset === stop.offset) return []
    const offset = stop.offset + (next.offset - stop.offset) * (stop.midpoint ?? 0.5)
    return [{ kind: 'midpoint', index: stop.index, offset, start: stop.offset, end: next.offset }]
  })
  const colors = stops.map((stop): Handle => ({
    kind: 'stop', index: stop.index, offset: stop.offset, start: 0, end: 1, color: gradientStopColor(stop),
  }))

  const update = (base: GradientFill, handle: Handle, offset: number) => {
    const fraction = clampGradientOffset((offset - handle.start) / (handle.end - handle.start))
    const rounded = Math.round(fraction * 1000) / 1000
    const stop = base.stops[handle.index]
    const patch = handle.kind === 'stop' ? { offset: rounded }
      : { midpoint: Math.max(0.01, Math.min(0.99, rounded)) }
    if (handle.kind === 'stop' ? stop.offset === patch.offset : (stop.midpoint ?? 0.5) === patch.midpoint) return base
    return { ...base, stops: base.stops.map((entry, i) => i === handle.index ? { ...entry, ...patch } : entry) }
  }

  const valueAt = (event: PointerGestureSample) => {
    const gesture = drag.current
    if (!gesture || gesture.source !== latest.current.gradient) return null
    if (!gesture.moved && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 2) return null
    gesture.moved = true
    const next = clientOffset(event.clientX, event.clientY)
    let delta = next - gesture.last
    if (circular) delta -= Math.round(delta)
    gesture.last = next
    gesture.offset += delta
    return update(gesture.source, gesture.handle, gesture.offset)
  }

  const clear = () => {
    if (!drag.current) return
    drag.current = null
    session.current = null
    setDraft(null)
    setActive(null)
    setPreview(gradient, null)
    onPreview?.(null)
  }

  // Crossing stops changes paint order. Keep pointer capture on the stable
  // group that owns the entire ramp, outside the sortable handle list.
  return <g ref={captureTarget} onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}>{[...midpoints, ...colors].map(handle => {
    const { kind, index, offset, start, end } = handle
    const key = kind + ':' + index, point = pointAt(offset)
    const color = kind === 'stop'
    const percent = Math.round((offset - start) / (end - start) * 1000) / 10
    const label = color ? 'Gradient stop ' + (index + 1) : 'Gradient midpoint after stop ' + (index + 1)
    return <g key={key} transform={`translate(${point.x} ${point.y})`}
      data-stop-index={color ? index : undefined} data-midpoint-index={color ? undefined : index}
      role="slider" tabIndex={0} aria-label={label} aria-valuenow={percent}
      aria-valuemin={color ? 0 : 1} aria-valuemax={color ? 100 : 99}
      className="group pointer-events-auto cursor-grab touch-none outline-none active:cursor-grabbing"
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onPointerDown={event => {
        const target = captureTarget.current
        if (event.button !== 0 || drag.current || !target) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.focus()
        drag.current = { handle, source: gradient, offset, moved: false,
          last: clientOffset(event.clientX, event.clientY), x: event.clientX, y: event.clientY }
        session.current = new PointerGestureSession({
          eventTarget: window,
          move(sample) {
            const next = valueAt(sample)
            if (!next) return
            setDraft(next)
            setPreview(gradient, next)
            onPreview?.(next)
          },
          up(sample) {
            const next = valueAt(sample)
            clear()
            if (next && next !== gradient) latest.current.onChange(next)
          },
          cancel: clear,
        }, { currentTarget: target, pointerId: event.pointerId, button: event.button, pointerType: event.pointerType })
        setActive(key)
        if (color) onSelect?.(index)
      }}
      onFocus={() => { if (color) onSelect?.(index) }}
      onKeyDown={event => {
        const { key } = event
        if (!['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'Home', 'End', 'Delete', 'Backspace', 'Escape'].includes(key)) return
        event.preventDefault()
        event.stopPropagation()
        if (key === 'Escape') { session.current?.cancel('escape'); return }
        if (key === 'Delete' || key === 'Backspace') {
          if (color && gradient.stops.length > 2) {
            onSelect?.(null)
            onChange({ ...gradient, stops: identifiedGradient(gradient).stops.filter((_, i) => i !== index) })
          } else if (!color) onChange(update(gradient, handle, (start + end) / 2))
          return
        }
        const sign = key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 1
        const step = event.shiftKey ? 0.1 : 0.01
        const next = update(gradient, handle, key === 'Home' ? start : key === 'End' ? end : offset + sign * step * (end - start))
        if (next !== gradient) onChange(next)
      }}>
      <title>{label} · {percent}%</title>
      <circle r={color ? 10 : 8} fill="transparent" />
      <circle r={color ? 9 : 7} fill="none"
        className={active === key || color && index === selectedStop ? 'stroke-sky-300' : 'stroke-transparent group-focus-visible:stroke-sky-300'} strokeWidth={2} />
      {color
        ? <><rect x={-6} y={-6} width={12} height={12} rx={2} fill="#101827" stroke="white" />
          <rect x={-5} y={-5} width={10} height={10} rx={1} fill={handle.color} stroke="#111827" /></>
        : <path d="M 0,-4.5 L 4.5,0 L 0,4.5 L -4.5,0 Z" strokeWidth={1.2} fill="#0f172a" stroke="white" />}
    </g>
  })}</g>
}
