'use client'

import { ModelNumber } from '../ModelNumber'
import type { NativeWeightBrush } from '@/lib/model3d/modeling/organic/nativeWeightBrush'

export interface WeightPaintControls {
  readonly enabled: boolean
  readonly brush: NativeWeightBrush
  readonly previewActive: boolean
  onEnabled(enabled: boolean): void
  onBrush(brush: NativeWeightBrush): void
  onLock(locked: boolean): void
}

const control = 'min-h-11 rounded border border-[var(--desktop-line,#32445d)] bg-[var(--desktop-raised,#19283c)] px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 disabled:opacity-50'

/** Keep the brush compact and keyboard-operable. Exact weight entry remains
 * in the same panel, independent of the color overlay and pointer gesture. */
export function ModelWeightBrushControls({ controls, bone, locked, deform }: {
  controls: WeightPaintControls; bone: string; locked: boolean; deform: boolean
}) {
  const { brush, enabled, previewActive } = controls
  const change = (patch: Partial<NativeWeightBrush>) => controls.onBrush({ ...brush, ...patch })
  return <section aria-label="Weight Paint brush" className="grid min-w-0 gap-2 rounded border border-[var(--desktop-line,#32445d)] p-2">
    <div className="flex flex-wrap items-center justify-between gap-x-2">
      <button type="button" aria-pressed={enabled} disabled={previewActive || !deform || locked}
        className={`${control} aria-pressed:border-sky-300 aria-pressed:bg-sky-950`}
        onClick={() => controls.onEnabled(!enabled)}>Weight Paint</button>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={locked} disabled={previewActive || !deform} onChange={e => controls.onLock(e.target.checked)}
          aria-label={`Lock weight ${bone}`} className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300" />
        Lock active bone
      </label>
    </div>
    {locked && <p className="text-slate-200">Unlock {bone} to paint or edit its weight.</p>}
    {!deform && <p className="text-slate-200">Choose a deform bone to paint weights.</p>}
    {enabled && <div className="grid min-w-0 gap-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0">Operation<select aria-label="Weight paint operation" className={`${control} mt-1 w-full`} value={brush.mode}
          onChange={e => change({ mode: e.target.value as NativeWeightBrush['mode'] })}>
          <option value="add">Add</option><option value="subtract">Subtract</option>
          <option value="replace">Replace</option><option value="smooth">Smooth</option>
        </select></label>
        <label className="min-w-0">Falloff<select aria-label="Weight paint falloff" className={`${control} mt-1 w-full`} value={brush.falloff}
          onChange={e => change({ falloff: Number(e.target.value) })}>
          <option value={0}>Hard</option><option value={1}>Linear</option><option value={2}>Soft</option>
        </select></label>
      </div>
      <ModelNumber label="Brush radius (px)" value={brush.radius} min={8} max={192} step={1} onChange={radius => change({ radius })} />
      <ModelNumber label={brush.mode === 'replace' ? 'Target weight (%)' : 'Brush strength (%)'}
        value={brush.value * 100} min={0} max={100} step={1} onChange={value => change({ value: value / 100 })} />
      <p className="text-slate-300">Drag over visible vertices. Esc cancels the stroke.</p>
    </div>}
  </section>
}
