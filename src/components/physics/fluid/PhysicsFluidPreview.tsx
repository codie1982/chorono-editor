'use client'

import { useState, type ReactNode } from 'react'
import type { preparePhysicsFluidBake } from '@/lib/simulation/fluid/PhysicsFluidBake'
import type { PhysicsFluidAuthoring } from '@/lib/types/physics'
import { labelClass } from '../PhysicsFormControls'
import { PhysicsFluidBounds, fluidBoundsViewBox } from './PhysicsFluidBounds'

type LiquidPreview = Awaited<ReturnType<typeof preparePhysicsFluidBake>>

/** Draw an accessible, retained sampled frame. The cache is in world meters;
 * the source rectangles and displayed particle positions use composition px.
 * This scrubber reads the prepared cache without moving the Timeline. */
export function PhysicsFluidPreview({ fluid, preview, startTimeMs, pixelsPerMeter }: {
  fluid: PhysicsFluidAuthoring
  preview: LiquidPreview
  startTimeMs: number
  pixelsPerMeter: number
}) {
  const [localTimeMs, setLocalTimeMs] = useState(0)
  const frame = preview.clip.frameAt(localTimeMs)
  const counts = preview.clip.statisticsAt(frame.timeMs)
  const durationMs = preview.report.durationMs
  return <section className="space-y-2" aria-label="Sampled Liquid">
    <LiquidDiagram fluid={fluid} label="Sampled Liquid particles">
      <path data-liquid-preview-particles="" d={particleDots(frame.positionsM, pixelsPerMeter)}
        fill="none" className="stroke-sky-300" strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </LiquidDiagram>
    <p role="status" aria-atomic="true" data-liquid-preview-counts=""
      data-active={counts.active} data-emitted={counts.emitted} data-drained={counts.drained}
      className="font-mono tabular-nums text-gray-200">
      {counts.active} active · {counts.emitted} emitted · {counts.drained} drained
    </p>
    <label className={labelClass}>
      <span className="flex justify-between gap-2">
        <span>Preview time</span>
        <output data-liquid-preview-time={frame.timeMs} className="font-mono tabular-nums">
          {Number((startTimeMs + frame.timeMs).toFixed(2))} ms
        </output>
      </span>
      <input type="range" aria-label="Liquid preview time" aria-valuetext={`${(startTimeMs + frame.timeMs).toFixed(2)} ms`} value={localTimeMs} min={0} max={durationMs} step="any"
        onChange={event => setLocalTimeMs(Number(event.target.value))} className="min-h-8 w-full accent-sky-400" />
    </label>
  </section>
}

/** Show the same composition-space geometry while editing or inspecting.
 * The container is always shown, even before there are sampled particles. */
export function LiquidDiagram({ fluid, label, children }: {
  fluid: PhysicsFluidAuthoring
  label: string
  children?: ReactNode
}) {
  return <div className="space-y-1.5">
    <svg role="img" aria-label={label} viewBox={fluidBoundsViewBox(fluid.boundsPx)}
      className="h-36 w-full rounded border border-gray-700 bg-gray-950/80" preserveAspectRatio="xMidYMid meet">
      <PhysicsFluidBounds fluid={fluid} />
      {children}
    </svg>
    <ul aria-label="Liquid diagram legend" className="flex flex-wrap gap-x-3 gap-y-1 text-gray-300">
      <li className="before:mr-1 before:inline-block before:w-3 before:border-t before:border-slate-300">Container</li>
      <li className="before:mr-1 before:inline-block before:w-3 before:border-t before:border-dashed before:border-sky-400">Emitter</li>
      {fluid.drainPx && <li className="before:mr-1 before:inline-block before:w-3 before:border-t before:border-dotted before:border-amber-300">Drain</li>}
      {children && <li className="before:mr-1 before:inline-block before:h-1.5 before:w-1.5 before:rounded-full before:bg-sky-300">Particle</li>}
    </ul>
  </div>
}

/** Pack one short subpath per actual center into a single SVG node. A
 * round line cap makes it a fixed-screen-size dot as the diagram scales. */
function particleDots(positionsM: Float32Array, pixelsPerMeter: number): string {
  const dots: string[] = []
  for (let index = 0; index < positionsM.length; index += 2) {
    dots.push(`M${positionsM[index] * pixelsPerMeter},${positionsM[index + 1] * pixelsPerMeter}h0.001`)
  }
  return dots.join('')
}
