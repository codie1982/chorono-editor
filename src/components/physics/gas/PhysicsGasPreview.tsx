'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { smokeOpticalAlpha } from '@/lib/simulation/gas/GasOptics'
import type { preparePhysicsGasBake } from '@/lib/simulation/gas/PhysicsGasBake'
import type { PhysicsGasAuthoring } from '@/lib/types/physics'
import { labelClass } from '../PhysicsFormControls'

type GasPreview = Awaited<ReturnType<typeof preparePhysicsGasBake>>
type FieldChannel = 'density' | 'temperature' | 'fuel' | 'emission'

interface SampleChannel {
  kind: FieldChannel
  label: string
  values: Float32Array
}

const diagnosticPalette = {
  density: [125, 211, 252], temperature: [251, 191, 36], fuel: [167, 139, 250], emission: [251, 146, 60],
} as const

const unitIntensity = {
  density: (value: number) => smokeOpticalAlpha(value, 1, 1),
  fuel: (value: number) => value,
  emission: (value: number) => Math.min(1, value),
}

/** Inspect recorded scalar cells in composition order. The scrubber uses
 * clip-local milliseconds and holds the last recorded sample. The Timeline
 * playhead and the accepted playback remain untouched. */
export function PhysicsGasPreview({ preview, startTimeMs, ambientK }: {
  preview: GasPreview
  startTimeMs: number
  ambientK: number
}) {
  const [localTimeMs, setLocalTimeMs] = useState(0)
  const [channel, setChannel] = useState<FieldChannel>('density')
  const clip = preview.clip
  const { columns, rows } = clip.header
  const frame = useMemo(() => clip.frameAt(localTimeMs), [clip, localTimeMs])
  const { peakDensity, peakTemperature, peakFuel, peakEmission } = useMemo(() => ({
    peakDensity: channelMaximum(frame.smoke),
    peakTemperature: channelMaximum(frame.temperature),
    peakFuel: frame.fuel && channelMaximum(frame.fuel),
    peakEmission: frame.emission && channelMaximum(frame.emission),
  }), [frame])
  const channels: SampleChannel[] = [
    { kind: 'density', label: 'Density', values: frame.smoke },
    { kind: 'temperature', label: 'Temperature', values: frame.temperature },
  ]
  if (frame.fuel) channels.push({ kind: 'fuel', label: 'Fuel fraction', values: frame.fuel })
  if (frame.emission) channels.push({ kind: 'emission', label: 'Flame emission', values: frame.emission })
  const current = channels.find(item => item.kind === channel) ?? channels[0]
  const timeLabel = `${Number((startTimeMs + frame.timeMs).toFixed(2))} ms`
  return <section className="space-y-2" aria-label="Sampled Smoke fields">
    <label className={labelClass}>Field channel
      <SelectControl aria-label="Smoke preview channel" className="min-h-9 w-full" value={current.kind}
        onChange={event => setChannel(channels.find(item => item.kind === event.target.value)?.kind ?? 'density')}>
        {channels.map(item => <option key={item.kind} value={item.kind}>{item.label}</option>)}
      </SelectControl>
    </label>
    <FieldRaster channel={current} ambientK={ambientK} columns={columns} rows={rows} />
    <div role="status" aria-atomic="true" className="space-y-0.5 text-gray-300">
      <p data-smoke-preview-density={peakDensity}>Peak density {Number(peakDensity.toFixed(4))} kg/m³</p>
      <p data-smoke-preview-temperature={peakTemperature}>Peak temperature {Number(peakTemperature.toFixed(2))} K</p>
      {peakFuel !== undefined && <p data-smoke-preview-fuel={peakFuel}>Peak fuel fraction {Number(peakFuel.toFixed(4))}</p>}
      {peakEmission !== undefined && <p data-smoke-preview-emission={peakEmission}>Peak flame emission {Number(peakEmission.toFixed(4))} 1/s</p>}
    </div>
    <label className={labelClass}>
      <span className="flex justify-between gap-2">
        <span>Preview time</span>
        <output data-smoke-preview-time={frame.timeMs} className="font-mono tabular-nums">{timeLabel}</output>
      </span>
      <input type="range" aria-label="Smoke preview time" aria-valuetext={timeLabel}
        value={localTimeMs} min={0} max={preview.report.durationMs} step="any"
        onChange={event => setLocalTimeMs(Number(event.target.value))} className="min-h-8 w-full accent-sky-400" />
    </label>
  </section>
}

/** Draw distinct domain/emitter outlines before a simulation is prepared.
 * Coordinates are the authored composition-pixel region in both axes. */
export function SmokeSourceDiagram({ gas }: { gas: PhysicsGasAuthoring }) {
  const { x, y, width, height } = gas.domainPx
  const margin = Math.max(width, height) * .035
  const viewBox = `${x - margin} ${y - margin} ${width + 2 * margin} ${height + 2 * margin}`
  const emitter = gas.emitterPx
  return <div className="space-y-1.5">
    <svg role="img" aria-label="Smoke source regions" viewBox={viewBox}
      className="h-36 w-full rounded border border-gray-700 bg-gray-950/80" preserveAspectRatio="xMidYMid meet">
      <rect x={x} y={y} width={width} height={height} data-smoke-bounds="domain" className="fill-none stroke-slate-300"
        strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <rect x={emitter.x} y={emitter.y} width={emitter.width} height={emitter.height} data-smoke-bounds="emitter"
        className="fill-sky-400/10 stroke-sky-400" strokeDasharray="6 3" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
    <ul aria-label="Smoke source legend" className="flex flex-wrap gap-x-3 gap-y-1 text-gray-300">
      <li className="before:mr-1 before:inline-block before:w-3 before:border-t before:border-slate-300">Domain</li>
      <li className="before:mr-1 before:inline-block before:w-3 before:border-t before:border-dashed before:border-sky-400">Emitter</li>
    </ul>
  </div>
}

/** The inspector owns one reusable RGBA cell grid for its lifetime. Fixed
 * density and heat mappings keep sequential frames visually comparable.
 * The solver cache is borrowed read-only and is never copied into React state. */
function FieldRaster({ channel, columns, rows, ambientK }: {
  channel: SampleChannel
  columns: number
  rows: number
  ambientK: number
}) {
  const { values, kind, label } = channel
  const surface = useRef<HTMLCanvasElement>(null)
  const pixels = useRef<ImageData>()
  useEffect(() => {
    const context = surface.current?.getContext('2d')
    if (!context) return
    let image = pixels.current
    if (!image || image.width !== columns || image.height !== rows) {
      image = context.createImageData(columns, rows)
      pixels.current = image
    }
    paintSmokeDiagnosticPixels(values, kind, ambientK, image.data)
    context.putImageData(image, 0, 0)
  }, [values, columns, rows, kind, ambientK])
  return <div className="rounded border border-gray-700 bg-gray-950/80">
    <canvas ref={surface} width={columns} height={rows} role="img"
      aria-label={`Recorded ${label.toLowerCase()} grid`}
      data-smoke-preview-grid={kind} className="block h-44 w-full object-contain [image-rendering:pixelated]" />
  </div>
}

/** Map one recorded scalar per cell to a diagnostic alpha. Density uses
 * 1 kg/m³ as the optical scale, and temperature maps a 250 K rise to full
 * opacity. Fuel fraction and flame emission use fixed 0–1 display
 * windows. This inspection does not change the render material. */
export function paintSmokeDiagnosticPixels(values: Float32Array, channel: FieldChannel, ambientK: number,
  output: Uint8ClampedArray): void {
  const [red, green, blue] = diagnosticPalette[channel]
  const intensity = channel === 'temperature' ? (value: number) => Math.max(0, Math.min(1, (value - ambientK) / 250))
    : unitIntensity[channel]
  for (let index = 0; index < values.length; index++) {
    const offset = index * 4
    output[offset] = red
    output[offset + 1] = green
    output[offset + 2] = blue
    output[offset + 3] = intensity(values[index]) * 255
  }
}

/** Return the highest recorded value without spreading the dense grid. */
function channelMaximum(values: Float32Array): number {
  let peak = 0
  for (let index = 0; index < values.length; index++) peak = Math.max(peak, values[index])
  return peak
}
