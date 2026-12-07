'use client'
import { SelectControl, CheckboxControl } from '@/components/inputs/NativeFieldControls'
import type { SplineOutlineController } from './useSplineOutline'
import type { OutlineSettings } from '@/lib/spline/outline'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import { SplinePreviewForm } from '../tools/SplinePreviewForm'

const input = 'rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-gray-100 disabled:opacity-40'
/** Offset settings are mounted only for an active preview. Replace is the
 * default and Keep source appends. The controller validates numeric inputs
 * and owns scene commands, cancellation and worker results. */
export function SplineOutlineControls({ controller: c }: { controller: SplineOutlineController }) {
  const change = <K extends keyof OutlineSettings>(key: K, value: OutlineSettings[K]) => c.setSettings(previous => ({ ...previous, [key]: value }))
  return <SplinePreviewForm title="Offset Path" actionName="Offset" canApply={c.canApply} onApply={c.apply} onCancel={c.close} error={c.error}
    note={c.keepSource ? 'Adds a new Object and keeps the source contours.' : 'Replaces the selected contours or edge chains.'}
    status={c.pending ? 'Calculating Offset…' : c.result ? `${c.result.outputVertices} vertices · ${c.result.objects.length} result Object(s)` : ''}>
    <label className="flex items-center justify-between gap-2">Direction<SelectControl aria-label="Offset direction" className={input} value={c.settings.side} onChange={e => change('side', e.target.value as OutlineSettings['side'])}>
      {(c.closed ? ['inside', 'outside'] : ['left', 'right', 'both']).map(side => <option key={side} value={side}>{side === 'inside' ? 'Inset · Inside' : side === 'outside' ? 'Outset · Outside' : side[0].toUpperCase() + side.slice(1)}</option>)}
    </SelectControl></label>
    <OutlineNumber label="Offset distance" value={c.settings.distancePx} min={.01} max={10000} onChange={v => change('distancePx', v)} />
    <label className="flex items-center justify-between gap-2">Join<SelectControl aria-label="Offset join" className={input} value={c.settings.join} onChange={e => change('join', e.target.value as OutlineSettings['join'])}>
      <option value="miter">Miter</option><option value="bevel">Bevel</option><option value="round">Round</option>
    </SelectControl></label>
    {c.settings.join === 'miter' && <OutlineNumber label="Offset miter limit" value={c.settings.miterLimit} min={1} max={100} unit="×" onChange={v => change('miterLimit', v)} />}
    <OutlineNumber label="Offset curve tolerance" value={c.settings.tolerancePx} min={.05} max={5} onChange={v => change('tolerancePx', v)} />
    <label className="flex min-h-8 items-center gap-2"><CheckboxControl aria-label="Keep Offset source" checked={c.keepSource}
      onChange={event => c.setKeepSource(event.target.checked)} />Keep source</label>
    {!!c.result?.bevelFallbacks && <p className="text-amber-200">{c.result.bevelFallbacks} miter join(s) use bevel at the chosen limit.</p>}
  </SplinePreviewForm>
}
/** Shared calculation widget; geometry is committed only by Apply, never by
 * input scrubbing. Units are logical composition pixels except miter ratio. */
function OutlineNumber({ label, value, min, max, unit = 'px', onChange }: { label: string; value: number; min: number; max: number; unit?: string; onChange(value: number): void }) {
  return <label className="flex items-center justify-between gap-2"><span>{label}</span><span className="flex items-center gap-1"><CalculationNumberInput aria-label={label} value={Number.isFinite(value) ? value : ''} min={min} max={max} step="any"
    className={input + ' w-24'} onCalculate={onChange} onChange={event => onChange(event.target.valueAsNumber)} />{unit}</span></label>
}
