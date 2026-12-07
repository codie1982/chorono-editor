import { useCallback, type Dispatch, type SetStateAction } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelVector } from '@/lib/model3d/content/types'
import type { ConstructionPlane } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { defaultModelArrayPattern } from '@/lib/model3d/modeling/object-tools/modelArrayPattern'
import { defaultModelObjectGrid } from '@/lib/model3d/modeling/object-tools/modelObjectGrid'
import { modelObjectArrayCountLimit, prepareModelObjectArray, type ModelObjectArrayPlan } from '@/lib/model3d/modeling/object-tools/modelObjectArray'
import { MAX_PRIMITIVE_OBJECTS } from '@/lib/model3d/modeling/poly/primitiveSource'
import { modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelArrayFields } from './ModelArrayFields'
import { useModelDuplicationPreview } from './useModelDuplicationPreview'

export type ModelArrayTool = 'array' | 'line'
export type ModelArrayToolSettings = Readonly<Record<string, unknown>>
export const MODEL_OBJECT_ARRAY_LABEL = 'Array Objects…'

/** Seed a pending Array or Line Clone tool within the selection's copy limit. */
export function modelArrayToolDefaults(tool: ModelArrayTool, countLimit: number): ModelArrayToolSettings {
  return { ...defaultModelArrayPattern, count: Math.min(defaultModelArrayPattern.count, countLimit),
    mode: tool === 'line' ? 'total' : defaultModelArrayPattern.mode, space: 'world', cloneMode: 'copy' }
}

/** The stack and the desktop menu can reveal the same Object Mode tool. */
export interface ModelObjectArrayEntry {
  open(): void
  disabled: boolean
}

/** Shared 3D Array and Line Clone panel. Preparation produces view-only
 * matrices, while one source command applies independent or linked clones.
 * Source/selection changes invalidate the open panel and its wire preview. */
export function ModelObjectArrayTool({ data, objectIds, disabled, tool, settings, setSettings, plane, setPlane, onClose, onApply, onPreview, line }: {
  data: Model3DData; objectIds: readonly string[]; disabled?: string; tool: ModelArrayTool
  settings: ModelArrayToolSettings; setSettings: Dispatch<SetStateAction<ModelArrayToolSettings>>
  plane: ConstructionPlane; setPlane(plane: ConstructionPlane): void
  onClose(): void; onApply(settings: Readonly<Record<string, unknown>>, basis: Model3DData): boolean; onPreview(plan?: ModelObjectArrayPlan): void
  line: { armed: boolean; error?: string; cancel(): void; arm(plane: ConstructionPlane, onSpan: (span: ModelVector) => void): void }
}) {
  const isLine = tool === 'line'
  const countLimit = modelObjectArrayCountLimit(data, objectIds.length)
  const initialSettings = modelArrayToolDefaults(tool, countLimit)
  const solve = useCallback((source: Model3DData, ids: readonly string[]) => prepareModelObjectArray(source, ids, settings), [settings])
  const { panel, prepared } = useModelDuplicationPreview({ data, objectIds, solve, enabled: true, blocked: !!disabled, onClose, onPreview })

  /** Keep the common axes and clone policy when switching between grids and
   * the linear/radial schema shared with the mesh Array modifier. */
  const update = (patch: Readonly<Record<string, unknown>>) => setSettings(current => {
    const { space, cloneMode } = current
    if (patch.pattern === 'grid' && current.pattern !== 'grid') {
      const columns = Math.min(defaultModelObjectGrid.columns, countLimit)
      const rows = Math.min(defaultModelObjectGrid.rows, Math.floor(countLimit / columns))
      return { ...defaultModelObjectGrid, columns, rows, space, cloneMode }
    }
    if (current.pattern === 'grid' && patch.pattern && patch.pattern !== 'grid') return { ...initialSettings, ...patch, space, cloneMode }
    return { ...current, ...patch }
  })

  const name = isLine ? 'Line Clone' : 'Object Array'
  return <section ref={panel} tabIndex={-1} aria-label={name}
    className="space-y-3 p-3 text-xs text-slate-200 outline-none"
    onKeyDown={event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (line.armed) line.cancel()
      else onClose()
    }}>
    <h3 className="font-semibold text-cyan-200">{name}</h3>
    <div className="grid grid-cols-2 gap-2">
      <label className="flex flex-col gap-1">Clone type<select aria-label="Clone type" value={String(settings.cloneMode)} className="rounded border border-slate-600 bg-slate-800 p-1"
        onChange={event => update({ cloneMode: event.target.value })}>
        <option value="copy">Copy</option><option value="reference">Reference Clone</option>
      </select></label>
      <label className="flex flex-col gap-1">Axes<select aria-label="Array axes" value={String(settings.space)} className="rounded border border-slate-600 bg-slate-800 p-1"
        onChange={event => update({ space: event.target.value })}>
        <option value="world">World</option><option value="local">Primary object local</option>
      </select></label>
    </div>
    {isLine && <div className="space-y-2 border-b border-slate-700 pb-2">
      <div className="flex items-center gap-2">
        <select aria-label="Line work plane" title="Line work plane" value={plane} disabled={line.armed} className="rounded border border-slate-600 bg-slate-800 p-1"
          onChange={event => setPlane(event.target.value as ConstructionPlane)}>
          <option value="xz">XZ</option><option value="xy">XY</option><option value="yz">YZ</option>
        </select>
        <button type="button" disabled={line.armed} className="rounded border border-slate-500 px-2 py-1 disabled:opacity-50"
          onClick={() => line.arm(plane, span => update({ stepX: span.x, stepY: span.y, stepZ: span.z, mode: 'total', space: 'world' }))}>Draw span</button>
      </div>
      {line.armed && <p role="status">Drag in the viewport to define the total span.</p>}
      {line.error && <p role="alert" className="text-amber-200">{line.error}</p>}
    </div>}
    <ModelArrayFields settings={settings} measure={modelMeasurement(data)} profile={tool} countLimit={countLimit} onChange={update} />
    <p role="status" className="tabular-nums text-slate-300">{prepared.plan?.newObjects ?? 0} new objects · {MAX_PRIMITIVE_OBJECTS} object limit</p>
    {(prepared.error || disabled) && <p role="alert" className="text-amber-200">{prepared.error ?? disabled}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!prepared.plan?.newObjects || line.armed} className="rounded border border-sky-500 bg-sky-900 px-3 py-1 disabled:opacity-40"
        onClick={() => { const plan = prepared.plan; if (plan && onApply({ ...plan.pattern, space: plan.space, cloneMode: plan.cloneMode }, data)) onClose() }}>
        {isLine ? 'Apply Line Clone' : 'Apply Array'}
      </button>
      <button type="button" className="rounded border border-slate-600 px-3 py-1" onClick={onClose}>
        {isLine ? 'Cancel Line Clone' : 'Cancel Array'}
      </button>
    </div>
  </section>
}
