'use client'
import { useRef, useState } from 'react'
import type { GradientFill } from '@/lib/types'
import { addGradientStop, MAX_GRADIENT_STOPS } from '@/lib/paint/gradientStops'
import { GradientStopsOverlay } from './GradientStopsOverlay'
import { useGradientPreview } from './GradientPreview'
import { GradientSwatch } from './GradientSwatch'

const width = 256, start = 12, end = 244
const pointAt = (offset: number) => ({ x: start + (end - start) * offset, y: 29 })

/** Show the actual paint preview over a normalized source ramp. Click empty
 * space to add a sampled color. Use the same handles as the viewport guide. */
export function GradientRamp({ gradient, onChange, onSelect, selectedStop }: {
  gradient: GradientFill
  onChange(gradient: GradientFill): void
  onSelect?(index: number | null): void
  selectedStop?: number | null
}) {
  const [draft, setDraft] = useState<{ source: GradientFill; value: GradientFill } | null>(null)
  const live = useGradientPreview()
  const preview = live?.source === gradient ? live.value : undefined
  const svg = useRef<SVGSVGElement>(null)
  const clientOffset = (x: number) => {
    const rect = svg.current?.getBoundingClientRect()
    return rect?.width ? ((x - rect.left) * width / rect.width - start) / (end - start) : 0
  }
  const shown = draft?.source === gradient ? draft.value : preview ?? gradient
  const canAdd = gradient.stops.length < MAX_GRADIENT_STOPS
  return <div className="relative h-10 min-w-0" role="group" aria-label="Gradient ramp">
    <div className="absolute inset-x-[4.6875%] top-0">
      <GradientSwatch gradient={{ ...shown, type: 'linear', angle: 0 }} />
    </div>
    <svg ref={svg} aria-label="Editable gradient preview" viewBox="0 0 256 40" preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
      <rect x={start} y={0} width={end - start} height={40} fill="transparent"
        className={canAdd ? 'pointer-events-auto cursor-crosshair' : undefined}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => {
          if (!canAdd) return
          event.stopPropagation()
          onSelect?.(gradient.stops.length)
          onChange(addGradientStop(gradient, clientOffset(event.clientX)))
        }}><title>Click to add a color stop</title></rect>
      <line x1={start} x2={end} y1="29" y2="29" stroke="#64748b" />
      <GradientStopsOverlay gradient={gradient} preview={preview} pointAt={pointAt} clientOffset={clientOffset}
        onChange={onChange} onSelect={onSelect} selectedStop={selectedStop}
        onPreview={value => setDraft(value ? { source: gradient, value } : null)} />
    </svg>
  </div>
}
