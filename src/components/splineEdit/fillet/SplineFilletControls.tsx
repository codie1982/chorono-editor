'use client'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import type { SplineFilletController } from './useSplineFillet'
import { SplinePreviewForm } from '../tools/SplinePreviewForm'
const input = 'rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-gray-100 disabled:opacity-40 focus-visible:outline focus-visible:outline-blue-300'

/** Progressive Point-mode controls in the existing dock. Preview settings own
 * no source/history; a visible diagnostic accompanies every refused Apply. */
export function SplineFilletControls({ controller: c }: { controller: SplineFilletController }) {
  return <SplinePreviewForm title="Fillet" canApply={c.canApply} onApply={c.apply} onCancel={c.close} error={c.error}
    note="Tangent circular arcs replace the selected corners."
    status={c.pending ? 'Calculating Fillet…' : c.result ? `${c.result.cuts.length} rounded corner(s) · preview only` : ''}>
    <label className="flex items-center justify-between gap-2"><span>Radius</span><span className="flex items-center gap-1"><CalculationNumberInput aria-label="Fillet radius" value={Number.isFinite(c.settings.radiusPx) ? c.settings.radiusPx : ''} min={.1} max={10000} step="any" className={input + ' w-24'}
      onCalculate={radiusPx => c.setSettings({ radiusPx })} onChange={e => c.setSettings({ radiusPx: e.target.valueAsNumber })} />px</span></label>
  </SplinePreviewForm>
}
