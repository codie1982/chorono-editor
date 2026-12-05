import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { polyModifierRecords } from '@/lib/model3d/modeling/stack/polyStackSource'
import { captureMirrorClipping, mirrorAxes, mirrorFieldLimits, mirrorOffset, type MirrorSettings } from '@/lib/model3d/modeling/stack/mirror/mirrorSettings'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from './ModelNumber'
import type { usePolyStackEditor } from './usePolyStackEditor'

const button = 'min-h-7 rounded border border-slate-600 px-2 hover:bg-slate-700 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'

/** Native M01 controls use the shared preview lease. Explicit clipping capture
 * stores input boundary IDs once; later position edits cannot cross the plane.
 * Plane/threshold UI uses scene units, portable source always uses metres. */
export function ModelMirrorSettings({ object, id, settings, measure, tool, onChange, part }: {
  object: PrimitiveObject; id: string; settings: Readonly<Record<string, unknown>>; measure: ReturnType<typeof modelMeasurement>
  tool: ReturnType<typeof usePolyStackEditor>; part?: 'plane' | 'seam'; onChange: (patch: Readonly<Record<string, unknown>>) => void
}) {
  const value = settings as MirrorSettings, axes = value.axes ?? ['x'], flipped = value.flipAxes ?? []
  return <>
    <p>Local axis planes · boundary-only merge · UV seams retained</p>
    {part !== 'seam' && <>
    {mirrorAxes.map(axis => <div key={axis} className="space-y-1">
      <label className="flex gap-2"><input type="checkbox" aria-label={`Mirror axis ${axis.toUpperCase()}`} checked={axes.includes(axis)} disabled={axes.length === 1 && axes.includes(axis)}
        onChange={event => onChange({ axes: mirrorAxes.filter(a => a === axis ? event.target.checked : axes.includes(a)) })} />Axis {axis.toUpperCase()}</label>
      {axes.includes(axis) && <>
        <ModelNumber label={`Plane offset ${axis.toUpperCase()} (${measure.unit})`} value={fromModelMeters(mirrorOffset(value, axis), measure)}
          min={fromModelMeters(mirrorFieldLimits.offset.min, measure)} max={fromModelMeters(mirrorFieldLimits.offset.max, measure)} resetValue={0}
          onChange={v => onChange({ [axis === 'x' ? 'offset' : axis === 'y' ? 'offsetY' : 'offsetZ']: toModelMeters(v, measure) })} />
        {value.bisect && <label className="flex gap-2"><input type="checkbox" aria-label={`Keep negative ${axis.toUpperCase()}`} checked={flipped.includes(axis)}
          onChange={event => onChange({ flipAxes: mirrorAxes.filter(a => a === axis ? event.target.checked : flipped.includes(a)) })} />Keep negative {axis.toUpperCase()}</label>}
      </>}
    </div>)}
    <label className="flex gap-2"><input type="checkbox" checked={value.bisect ?? false} onChange={event => onChange({ bisect: event.target.checked })} />Bisect input</label>
    </>}
    {part !== 'plane' && <>
    <label className="flex gap-2"><input type="checkbox" checked={value.merge ?? false} onChange={event => onChange({ merge: event.target.checked })} />Merge boundary seam</label>
    <ModelNumber label={`Merge threshold (${measure.unit})`} value={fromModelMeters(value.mergeThreshold ?? 1e-5, measure)} step={.001}
      min={fromModelMeters(mirrorFieldLimits.mergeThreshold.min, measure)} max={fromModelMeters(mirrorFieldLimits.mergeThreshold.max, measure)} resetValue={fromModelMeters(1e-5, measure)}
      onChange={v => onChange({ mergeThreshold: toModelMeters(v, measure) })} />
    <p>Clipping: {value.clipping ? Object.values(value.clipping.vertices).reduce((n, ids) => n + (ids?.length ?? 0), 0) : 0} captured input seam vertices. Bisect intersections stay on their plane.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={tool.active} onClick={() => {
        try {
          const mesh = evaluatePolyObject(object, polyModifierRecords(object).findIndex(record => record.id === id)).mesh
          tool.execute({ kind: 'update', id, settings: { clipping: captureMirrorClipping(mesh, value) } })
        } catch (error) { tool.reportError(error) }
      }}>Capture clipping seam</button>
      <button type="button" className={button} disabled={tool.active || !value.clipping} onClick={() => tool.execute({ kind: 'update', id, settings: { clipping: null } })}>Clear clipping</button>
    </div>
    </>}
  </>
}
