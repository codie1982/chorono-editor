'use client'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { WorkbenchWindow } from '@/components/dock/WorkbenchWindow'
import type { ArrayPattern } from '@/lib/array/ArrayTypes'
import type { ArrayAuthoringController } from '@/components/array/useArrayAuthoring'
import { ArrayPatternFields } from '@/components/array/ArrayPatternFields'
import { ArrayCommonFields } from '@/components/array/ArrayCommonFields'
import { ArrayPreviewSummary } from '@/components/array/ArrayPreviewSummary'

export interface ArrayModalProps { authoring: ArrayAuthoringController }

/** Floating Array controls permit canvas handles and pan/zoom while open.
 * The production authoring adapter owns the pinned source/plan/history; this
 * view owns numeric controls and Apply/Cancel. A failed Apply stays open.
 * Numeric controls are single-pointer/keyboard alternatives to every handle.
 * It is deliberately non-modal because the canvas remains an interactive peer.
 */
export default function ArrayModal({ authoring }: ArrayModalProps) {
  const { settings, plan, error } = authoring
  const canApply = !!plan && !error && plan.summary.newOccurrences > 0
  return <WorkbenchWindow id="array" title={`Array ${authoring.sourceCount > 1 ? `${authoring.sourceCount} selected sources` : `“${authoring.sourceName}”`}`}
    label="Array selection" icon="▦" onClose={authoring.close} help={<DocumentationHelp topic="editor/layers/arrays" />}>
    <div data-array-controls>
      <div className="grid grid-cols-[90px_minmax(0,1fr)] gap-3">
      <div role="group" aria-label="Array pattern" className="grid content-start gap-1">{(['linear','grid','radial','path'] as const).map(pattern =>
        <button key={pattern} type="button" aria-label={`Array ${pattern[0].toUpperCase()}${pattern.slice(1)}`} aria-pressed={settings.pattern === pattern}
          className={`rounded border px-2 py-2 text-xs ${settings.pattern === pattern ? 'border-blue-400 bg-blue-700 text-white' : 'border-slate-600 bg-slate-800'}`}
          onClick={() => authoring.setPattern(pattern as ArrayPattern)}>{pattern[0].toUpperCase()}{pattern.slice(1)}</button>)}</div>
      <div className="min-w-0"><ArrayPatternFields settings={settings} setSettings={authoring.setSettings} paths={authoring.pathLayers} />
      <ArrayCommonFields authoring={authoring} /></div></div>
      <ArrayPreviewSummary plan={plan} />
      {error && <p role="alert" className="mb-3 rounded border border-rose-700 bg-rose-950/50 p-2 text-xs text-rose-200">{error}</p>}
      {!!plan?.diagnostics.length && <p role="status" className="mb-3 text-xs text-amber-200">{plan.diagnostics.join(' ')}</p>}
      <p className="mb-3 text-xs text-slate-400">Drag the viewport step, spacing or center handles; the same values are editable above. Preview does not change source or history.</p>
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-slate-700 bg-slate-900 pt-3">
        <button type="button" aria-label="Cancel array" onClick={authoring.close} className="rounded border border-slate-500 px-3 py-2 text-xs">Cancel</button>
        <button type="button" aria-label="Apply array" disabled={!canApply} onClick={authoring.apply}
          className="rounded bg-blue-600 px-3 py-2 text-xs text-white disabled:cursor-not-allowed disabled:opacity-40">Apply Array</button>
      </div>
    </div>
  </WorkbenchWindow>
}
