'use client'
import { ModelNativeSkinSettings } from './rig/ModelNativeSkinSettings'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import type { Layer } from '@/lib/types'
import { ModelCurveSourceControls } from './ModelCurveSourceControls'
import { useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { polySelectionVertexIds } from '@/lib/model3d/modeling/poly/editSelection'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import type { EditPolySource } from '@/lib/model3d/modeling/poly/editPolySource'
import { polyModifierRecords } from '@/lib/model3d/modeling/stack/polyStackSource'
import { polyModifierRegistry } from '@/lib/model3d/modeling/stack/polyModifiers'
import type { ModelVector } from '@/lib/model3d/content/types'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from './ModelNumber'
import { ModelSubdivisionSettings } from './ModelSubdivisionSettings'
import { ModelArrayFields } from './ModelArrayFields'
import { ModelModifierFields } from './ModelModifierFields'
import type { usePolyStackEditor } from './usePolyStackEditor'

const button = 'min-h-7 rounded border border-slate-600 px-2 hover:bg-slate-700 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'
type Tool = ReturnType<typeof usePolyStackEditor>

/** Stack storage runs base-to-output; the visible list reverses that order.
 * Each row keeps its stable ID through toggles, moves and Undo. Numerical edits
 * use the shared preview lease, with explicit Commit/Cancel and last-good mesh.
 * Select captures existing component selection at that row's input stage. */
export function ModelModifierStackPanel({ data, object, selection, tool, splineSources }: {
  data: Model3DData; object: PrimitiveObject; selection: PolyEditSelection | null; tool: Tool; splineSources?: readonly Layer[]
}) {
  const [activeId, setActiveId] = useState<string>()
  const records = polyModifierRecords(object), active = records.find(record => record.id === activeId) ?? records.at(-1)
  const pending = tool.value?.kind === 'update' && tool.value.id === active?.id ? tool.value.settings : undefined
  const settings = pending ? { ...active!.settings, ...pending } : active?.settings
  const measure = modelMeasurement(data)
  const patch = (changed: Readonly<Record<string, unknown>>) => tool.update({ kind: 'update', id: active!.id, settings: { ...pending, ...changed } })
  return <section aria-label="Modifier stack" data-model-command-preview className="space-y-3 text-xs text-slate-200">
    <h3 className="font-semibold text-cyan-200">Modifier Stack</h3>
    <p className="text-slate-400">Evaluation ↑ · base to output</p>
    <label className="flex items-center justify-between gap-2">Add modifier
      <select aria-label="Add modifier" value="" disabled={tool.active || records.length >= 32} className={`${button} bg-slate-800`} onChange={event => {
        if (!event.target.value) return
        const id = `mod_${crypto.randomUUID().replaceAll('-', '')}`
        tool.execute({ kind: 'add', type: event.target.value as 'editPoly' | 'select' | 'xform' | 'mirror' | 'subdivision' | 'shell' | 'bevel' | 'array' | 'splineExtrude' | 'sweep' | 'lathe' | 'bend' | 'pathDeform' | 'skin', id }); setActiveId(id)
      }}><option value="" disabled>Choose…</option>
        {polyModifierRegistry.list().map(item => <option key={item.type} value={item.type}>{item.label}</option>)}
      </select>
    </label>
    <ol aria-label="Modifier evaluation order" className="space-y-2">
      {[...records].reverse().map(record => {
        const index = records.indexOf(record), label = polyModifierRegistry.get(record.type).descriptor.label
        return <li key={record.id} className={`rounded border p-2 ${active?.id === record.id ? 'border-sky-400 bg-[#102238]' : 'border-slate-700'}`}>
          <div className="flex items-center gap-2">
            <input aria-label={`${label} enabled ${record.id}`} type="checkbox" disabled={tool.active} checked={record.enabled}
              onChange={event => tool.execute({ kind: 'toggle', id: record.id, enabled: event.target.checked })} />
            <button type="button" disabled={tool.active} aria-pressed={active?.id === record.id} aria-label={`Inspect ${label} ${record.id}`}
              className={`${button} min-w-0 flex-1 text-left`} onClick={() => setActiveId(record.id)}>{index + 1} · {label}</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            <button type="button" className={button} disabled={tool.active || index === records.length - 1} aria-label={`Move ${label} toward output ${record.id}`} onClick={() => tool.execute({ kind: 'move', id: record.id, direction: 1 })}>↑</button>
            <button type="button" className={button} disabled={tool.active || index === 0} aria-label={`Move ${label} toward base ${record.id}`} onClick={() => tool.execute({ kind: 'move', id: record.id, direction: -1 })}>↓</button>
            <button type="button" className={button} disabled={tool.active} aria-label={`Remove ${label} ${record.id}`} onClick={() => tool.execute({ kind: 'remove', id: record.id })}>Remove</button>
          </div>
        </li>
      })}
    </ol>
    <div className="rounded border border-slate-600 bg-[#101b2d] p-2">{object.editableMesh ? 'Editable Mesh · base' : `${object.geometry.kind} · parametric base`}</div>
    {active && settings && <fieldset className="space-y-3 border-t border-slate-700 pt-3">
      <legend className="font-semibold">{polyModifierRegistry.get(active.type).descriptor.label} settings</legend>
      {['shell', 'bevel', 'splineExtrude', 'sweep', 'lathe', 'bend', 'pathDeform'].includes(active.type) && <ModelModifierFields descriptor={polyModifierRegistry.get(active.type).descriptor} settings={settings} measure={measure} onChange={patch} />}
      {['splineExtrude', 'sweep', 'lathe', 'pathDeform'].includes(active.type) && <ModelCurveSourceControls kind={active.type} settings={settings} sources={splineSources} measure={measure} onChange={patch} />}
      {active.type === 'skin' && <ModelNativeSkinSettings source={settings.source as NativeSkinSource} mesh={evaluatePolyObject(object, records.indexOf(active)).mesh} measure={measure} onChange={source => patch({ source })} />}
      {active.type === 'array' && <><p>Mesh-local occurrences · source included · independent topology</p><ModelArrayFields settings={settings} measure={measure} onChange={patch} /></>}
      {active.type === 'subdivision' && <ModelSubdivisionSettings object={object} id={active.id} settings={settings} selection={selection} tool={tool} />}
      {active.type === 'mirror' && <>
        <p>Local X plane · separate reflected copy</p>
        <ModelNumber label={`Plane offset X (${measure.unit})`} value={fromModelMeters(settings.offset as number, measure)}
          onChange={value => patch({ offset: toModelMeters(value, measure) })} />
      </>}
      {active.type === 'xform' && (['translation', 'rotation', 'scale', 'pivot', 'gizmoRotation'] as const).map(field => {
        const vector = settings[field] as ModelVector
        const length = field === 'translation' || field === 'pivot', label = field === 'gizmoRotation' ? 'Gizmo rotation' : field[0].toUpperCase() + field.slice(1)
        return <div key={field} className="space-y-1"><h4 className="text-slate-400">{label}{length ? ` · ${measure.unit}` : field.includes('otation') ? ' · degrees' : ''}</h4>
          {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`${label} ${axis.toUpperCase()}`}
            value={length ? fromModelMeters(vector[axis], measure) : vector[axis]} step={field === 'scale' ? .1 : 1}
            onChange={value => patch({ ...settings, [field]: { ...vector, [axis]: length ? toModelMeters(value, measure) : value } })} />)}
        </div>
      })}
      {active.type === 'select' && <>
        <p>{(settings.vertexIds as readonly string[]).length} vertices · hard mask (0 / 1)</p>
        <button type="button" className={button} disabled={tool.active || !selection?.ids.length} onClick={() => {
          try { tool.execute({ kind: 'select', id: active.id, vertexIds: polySelectionVertexIds(objectMeshSnapshot(object), selection!) }) }
          catch (error) { tool.reportError(error) }
        }}>Capture mesh selection</button>
        <button type="button" className={button} disabled={tool.active} onClick={() => {
          try { tool.execute({ kind: 'select', id: active.id, vertexIds: evaluatePolyObject(object, records.indexOf(active)).mesh.vertices.map(vertex => vertex.id) }) }
          catch (error) { tool.reportError(error) }
        }}>Select all</button>
        <button type="button" className={`${button} ml-2`} disabled={tool.active} onClick={() => tool.execute({ kind: 'select', id: active.id, vertexIds: [] })}>Select none</button>
      </>}
      {active.type === 'editPoly' && <>
        <p>{(settings.source as EditPolySource).operations.length} operations · Native mesh tools append to an enabled tail Edit Poly.</p>
        {(settings.source as EditPolySource).operations.map((operation, i) => operation.kind === 'extrude-face' || operation.kind === 'inset-face' ? <ModelNumber key={operation.id} label={`${operation.kind === 'inset-face' ? 'Inset' : 'Extrude'} ${i + 1} (${measure.unit})`}
          value={fromModelMeters(operation.parameters.distance, measure)} onChange={value => {
            const source = settings.source as EditPolySource
            patch({ source: { ...source, operations: source.operations.map(item => item === operation ? { ...operation, parameters: { distance: toModelMeters(value, measure) } } : item) } })
          }} /> : <p key={operation.id}>{operation.kind === 'target-weld' ? 'Target Weld' : 'Dissolve'} {i + 1} · {operation.selectionIds.join(' → ')}</p>)}
      </>}
    </fieldset>}
    {tool.active && <div className="space-y-2 rounded border border-sky-700 p-2">
      <p>Modifier preview · Enter commits · Esc cancels</p>
      {tool.error && <p role="alert" className="text-red-300">{tool.error}</p>}
      <div className="flex gap-2"><button type="button" className={button} disabled={!!tool.error} onClick={tool.commit}>Commit modifier</button>
        <button type="button" className={button} onClick={tool.cancel}>Cancel modifier</button></div>
    </div>}
    <div className="flex flex-wrap gap-2 border-t border-slate-700 pt-3">
      <button type="button" className={button} disabled={!active || tool.active} onClick={() => active && tool.execute({ kind: 'applyThrough', id: active.id })}>Apply through selected</button>
      <button type="button" className={button} disabled={!records.length || tool.active} onClick={() => tool.execute({ kind: 'collapse' })}>Collapse all</button>
    </div>
  </section>
}
