import type { Model3DData } from '@/lib/model3d/types'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { modelMeasurement, fromModelMeters, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import type { usePolyEditTools } from './usePolyEditTools'
import { ModelNumber } from './ModelNumber'

/** Selection-aware Q1-D controls, sharing preview/commit/cancel behavior with
 * Extrude. Target Weld explicitly identifies the two selected vertex IDs in
 * click order. Invalid geometry never enables Commit; distance converts once
 * at the display boundary. No UI-only source mutations or implicit cleanups. */
export function ModelPolyToolControls({ data, selection, tool, disabled }: { data: Model3DData; selection: PolyEditSelection; tool: ReturnType<typeof usePolyEditTools>; disabled: boolean }) {
  const request = tool.value?.request, measure = modelMeasurement(data), button = 'min-h-7 rounded border border-slate-600 px-2 disabled:opacity-40'
  return <section aria-label="Edit Poly tools" className="space-y-2 border-t border-slate-700 pt-2">
    {tool.active && request ? <>
      <h4 className="font-semibold">{request.kind === 'inset-face' ? 'Inset' : request.kind === 'target-weld' ? 'Target Weld' : 'Dissolve'} preview</h4>
      {request.kind === 'inset-face' && <ModelNumber label={`Inset distance (${measure.unit})`} value={fromModelMeters(request.parameters.distance, measure)} onChange={distance => tool.updateDistance(toModelMeters(distance, measure))} />}
      {request.kind === 'target-weld' && <p>{request.selectionIds[0]} → {request.selectionIds[1]} · target survives</p>}
      {tool.error && <p role="alert" className="text-red-300">{tool.error}</p>}
      <div className="flex gap-2"><button type="button" className={button} disabled={!!tool.error} onClick={tool.commit}>Commit Edit Poly</button><button type="button" className={button} onClick={tool.cancel}>Cancel Edit Poly</button></div>
    </> : <>
      <button type="button" className={button} disabled={disabled || selection.mode !== 'polygon' || selection.ids.length !== 1} onClick={() => tool.start('inset-face')}>Inset face</button>
      <button type="button" className={`${button} ml-2`} disabled={disabled || selection.mode !== 'edge' || selection.ids.length !== 1} onClick={() => tool.start('dissolve-edge')}>Dissolve edge</button>
      <button type="button" className={button} disabled={disabled || selection.mode !== 'vertex' || selection.ids.length !== 2} onClick={() => tool.start('target-weld')}>Target Weld</button>
      {selection.mode === 'vertex' && selection.ids.length === 2 && <p>Source {selection.ids[0]} → target {selection.ids[1]} (last selected)</p>}
    </>}
  </section>
}
