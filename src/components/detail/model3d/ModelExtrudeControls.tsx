'use client'
import { ModelNumber } from './ModelNumber'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import type { Model3DData } from '@/lib/model3d/types'
import type { useFaceExtrude } from './useFaceExtrude'

type Extrude = ReturnType<typeof useFaceExtrude>

/** Show the supported single-face tool and its explicit preview/commit state.
 * Distance uses the scene display unit, converted once to local metres. */
export function ModelExtrudeControls({ data, tool, eligible }: { data: Model3DData; tool: Extrude; eligible: boolean }) {
  const measurement = modelMeasurement(data)
  return <section aria-label="Face Extrude" className="space-y-2 border-t border-slate-700 pt-2">
    {tool.active ? <>
      <h4 className="font-semibold">Extrude preview</h4>
      <ModelNumber label={`Distance (${measurement.unit})`} value={fromModelMeters(tool.distance, measurement)}
        onChange={value => tool.update(toModelMeters(value, measurement))} />
      {tool.error && <p role="alert" className="text-red-300">{tool.error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={!!tool.error} onClick={tool.commit} className="min-h-7 rounded border border-slate-600 px-2 disabled:opacity-50">Commit Extrude</button>
        <button type="button" onClick={tool.cancel} className="min-h-7 rounded border border-slate-600 px-2">Cancel Extrude</button>
      </div>
    </> : <button type="button" disabled={!eligible} title={eligible ? 'Extrude along the face normal' : 'Select one convex planar face'}
      onClick={tool.start} className="min-h-7 rounded border border-slate-600 px-2 disabled:opacity-50">Extrude face</button>}
  </section>
}
