'use client'
import { WorkbenchWindow } from '@/components/dock/WorkbenchWindow'
import { ArrayPreviewSummary } from './ArrayPreviewSummary'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { ArrayAuthoringController } from './useArrayAuthoring'
import type { MirrorAxis } from '@/lib/array/ArrayForestTypes'

const field = 'min-w-0 rounded border border-slate-600 bg-slate-900 p-1'

/** Keep the original and preview one editable copy per origin. Reflection
 * direction and the axes available for dragging the origin are independent. */
export function MirrorWindow({ authoring }: { authoring: ArrayAuthoringController }) {
  const { mirrorAxes, plan, error } = authoring
  return <WorkbenchWindow id="mirror" title={`Mirror “${authoring.sourceName}”`}
    label="Mirror selection" icon="⇆" onClose={authoring.close}>
    <div className="space-y-3 text-xs">
      {mirrorAxes.map((axis, index) => <fieldset key={index} className="space-y-2 rounded border border-slate-700 p-2">
        <legend className="px-1">Mirror origin {index + 1}</legend>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1">Reflect along<select className={field} value={axis.axis}
            onChange={event => authoring.updateMirror(index, { axis: event.target.value as MirrorAxis['axis'] })}>
            <option value="x">X · vertical axis</option><option value="y">Y · horizontal axis</option>
          </select></label>
          <label className="grid gap-1">Origin drag<select className={field} value={axis.movement}
            onChange={event => authoring.updateMirror(index, { movement: event.target.value as MirrorAxis['movement'] })}>
            <option value="both">Free X/Y</option><option value="x">X only</option><option value="y">Y only</option>
          </select></label>
          <div>Origin X (px)<ScrubInput fieldLabel="Mirror origin X" value={axis.x} onChange={x => authoring.updateMirror(index, { x })} /></div>
          <div>Origin Y (px)<ScrubInput fieldLabel="Mirror origin Y" value={axis.y} onChange={y => authoring.updateMirror(index, { y })} /></div>
        </div>
        <button type="button" disabled={mirrorAxes.length === 1} onClick={() => authoring.removeMirror(index)}
          className={field + ' disabled:opacity-40'}>Remove origin</button>
      </fieldset>)}
      <button type="button" className={field + ' disabled:opacity-40'} disabled={mirrorAxes.length >= 8}
        onClick={authoring.addMirror}>Add mirror origin</button>
      <ArrayPreviewSummary plan={plan} />
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={field} onClick={authoring.close}>Cancel</button>
        <button type="button" disabled={!plan || !!error} className="rounded bg-blue-700 px-3 py-1.5 disabled:opacity-40"
          onClick={authoring.apply}>Apply Mirror</button>
      </div>
    </div>
  </WorkbenchWindow>
}
