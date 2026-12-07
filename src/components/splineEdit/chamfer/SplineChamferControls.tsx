'use client'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import type { SplineChamferController } from './useSplineChamfer'
import { SplinePreviewForm } from '../tools/SplinePreviewForm'
const input = 'rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-gray-100 disabled:opacity-40 focus-visible:outline focus-visible:outline-blue-300'

/** Progressive Point-mode controls in the existing dock. Preview settings own
 * no source/history; a visible diagnostic accompanies every refused Apply. */
export function SplineChamferControls({ controller: c }: { controller: SplineChamferController }) {
  return <SplinePreviewForm title="Chamfer" canApply={c.canApply} onApply={c.apply} onCancel={c.close} error={c.error}
    note="The cut distance runs along each adjacent edge. Corners become straight bevels."
    status={c.pending ? 'Calculating Chamfer…' : c.result ? `${c.result.cuts.length} bevel(s) · preview only` : ''}>
    <label className="flex items-center justify-between gap-2"><span>Cut distance</span><span className="flex items-center gap-1"><CalculationNumberInput aria-label="Chamfer distance" value={Number.isFinite(c.settings.distancePx) ? c.settings.distancePx : ''} min={.1} max={10000} step="any" className={input + ' w-24'}
      onCalculate={distancePx => c.setSettings({ distancePx })} onChange={e => c.setSettings({ distancePx: e.target.valueAsNumber })} />px</span></label>
  </SplinePreviewForm>
}
