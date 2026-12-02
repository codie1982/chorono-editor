import { useCallback, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { defaultModelObjectMirror, prepareModelObjectMirror, type ModelObjectMirrorSettings } from '@/lib/model3d/modeling/object-tools/modelObjectMirror'
import { mirrorAxes } from '@/lib/model3d/modeling/stack/mirror/mirrorSettings'
import { ModelNumber } from './ModelNumber'
import styles from '../ItemDetailWorkspace.module.css'
import { useModelDuplicationPreview } from './useModelDuplicationPreview'

type MirrorPlan = ReturnType<typeof prepareModelObjectMirror>

/** Preview one separate occurrence per axis with the same bounded wire guide
 * as Object Array. A changed source or selection ends the pending operation. */
export function ModelObjectMirrorTool({ data, objectIds, paneSize, onClose, onApply, onPreview }: {
  data: Model3DData; objectIds: readonly string[]; paneSize: { width: number; height: number }
  onClose(): void; onApply(settings: ModelObjectMirrorSettings, basis: Model3DData): boolean; onPreview(plan?: MirrorPlan): void
}) {
  const [settings, setSettings] = useState(defaultModelObjectMirror)
  const measure = modelMeasurement(data)
  const solve = useCallback((source: Model3DData, ids: readonly string[]) => prepareModelObjectMirror(source, ids, settings), [settings])
  const { panel, prepared: preparation } = useModelDuplicationPreview({ data, objectIds, solve, enabled: settings.axes.length > 0, onClose, onPreview })

  return <section ref={panel} tabIndex={-1} aria-label="Object Mirror"
    style={{ maxWidth: Math.max(0, paneSize.width - 16), maxHeight: Math.max(60, Math.min(490, paneSize.height - (paneSize.width < 360 ? 100 : 58))) }}
    className={styles.modelToolPopover + ' pointer-events-auto mt-1 w-72 space-y-3 overflow-y-auto rounded border border-slate-600 bg-[#101b2d] p-3 text-xs text-slate-200 shadow-xl'}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } }}>
    <h3 className="font-semibold text-cyan-200">Object Mirror</h3>
    <label className="flex items-center justify-between gap-2">Axes
      <select aria-label="Mirror axes space" value={settings.space} className="rounded border border-slate-600 bg-slate-800 p-1"
        onChange={event => setSettings(current => ({ ...current, space: event.target.value === 'local' ? 'local' : 'world' }))}>
        <option value="world">World</option>
        <option value="local">Primary object local</option>
      </select>
    </label>
    <fieldset className="space-y-2 rounded border border-slate-700 p-2">
      <legend className="px-1">Reflection planes</legend>
      <div className="grid grid-cols-3 gap-1">
        {mirrorAxes.map(axis => <label key={axis} className="flex min-h-8 items-center gap-2 rounded px-2 hover:bg-slate-800">
          <input type="checkbox" checked={settings.axes.includes(axis)} aria-label={'Mirror ' + axis.toUpperCase()}
            onChange={event => {
              const checked = event.target.checked
              setSettings(current => ({ ...current, axes: checked ? [...current.axes, axis] : current.axes.filter(value => value !== axis) }))
            }} />{axis.toUpperCase()}
        </label>)}
      </div>
      {mirrorAxes.filter(axis => settings.axes.includes(axis)).map(axis => <ModelNumber key={axis} label={'Plane ' + axis.toUpperCase()}
        value={fromModelMeters(settings.origin[axis], measure)} unit={measure.unit}
        min={fromModelMeters(-1e5, measure)} max={fromModelMeters(1e5, measure)} clampInput
        onChange={value => setSettings(current => ({ ...current, origin: { ...current.origin, [axis]: toModelMeters(value, measure) } }))} />)}
    </fieldset>
    <p className="text-slate-300">Creates editable copies of the evaluated mesh at the authored transform. Copies have no animation tracks or modifier stack.</p>
    <p role="status" className="tabular-nums">{preparation.plan?.newObjects ?? 0} new objects</p>
    {preparation.error && <p role="alert" className="text-amber-200">{preparation.error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!preparation.plan} className="rounded border border-sky-500 bg-sky-900 px-3 py-1 disabled:opacity-40"
        onClick={() => { if (onApply(settings, data)) onClose() }}>Apply Mirror</button>
      <button type="button" className="rounded border border-slate-600 px-3 py-1" onClick={onClose}>Cancel Mirror</button>
    </div>
  </section>
}
