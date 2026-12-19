'use client'
import { ModelNativeSkinSettings } from './rig/ModelNativeSkinSettings'
import { resolveNativeBone } from '@/lib/model3d/modeling/organic/nativeRigState'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import type { Layer } from '@/lib/types'
import { ModelCurveSourceControls } from './ModelCurveSourceControls'
import { useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import { polySelectionVertexIds } from '@/lib/model3d/modeling/poly/editSelection'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import type { EditPolySource } from '@/lib/model3d/modeling/poly/editPolySource'
import { readUvMapSettings, type UvMapSettings } from '@/lib/model3d/modeling/stack/UvMapModifier'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { primitiveUvProjectionFaces } from '@/lib/model3d/uv/primitiveUvChannels'
import { xformFieldLimits } from '@/lib/model3d/modeling/stack/XFormModifier'
import { polyModifierRecords } from '@/lib/model3d/modeling/stack/polyStackSource'
import { polyModifierRegistry } from '@/lib/model3d/modeling/stack/polyModifiers'
import type { ModelVector } from '@/lib/model3d/content/types'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from './ModelNumber'
import { ModelOptimizeSettings } from './ModelOptimizeSettings'
import type { OptimizeSettings } from '@/lib/model3d/modeling/optimize/native'
import { ModelSubdivisionSettings } from './ModelSubdivisionSettings'
import { ModelMirrorSettings } from './ModelMirrorSettings'
import { ModelArrayFields } from './ModelArrayFields'
import { MODEL_OBJECT_ARRAY_LABEL, type ModelObjectArrayEntry } from './ModelObjectArrayTool'
import { ModelModifierFields } from './ModelModifierFields'
import { ModelUvMapModifierSettings, type UvModifierGizmo } from './ModelUvMapModifierSettings'

export type { UvModifierGizmo } from './ModelUvMapModifierSettings'
import type { usePolyStackEditor } from './usePolyStackEditor'

import styles from './ModelMeshInspector.module.css'
import { ModelEditPreviewActions } from './ModelEditPreviewActions'

const editPolyOperationLabels = {
  'target-weld': 'Target Weld', 'dissolve-edge': 'Dissolve', 'connect-edges': 'Connect',
  'chamfer-edges': 'Chamfer', 'fillet-edges': 'Fillet', 'extrude-boundary': 'Extrude Boundary', 'cap-border': 'Cap Border',
  'bevel-face': 'Bevel Face', bridge: 'Bridge',
} as const

const button = styles.button
const choices = polyModifierRegistry.list()
const categories = Array.from(new Set(choices.map(item => item.category)))
type Tool = ReturnType<typeof usePolyStackEditor>

const editPolyModes: Readonly<Record<string, PolySelectionMode>> = {
  Vertex: 'vertex', Edge: 'edge', Face: 'polygon', Border: 'border', Element: 'element',
}

const modifierModes: Readonly<Record<string, readonly string[]>> = {
  editPoly: Object.keys(editPolyModes), select: ['Selection'], xform: ['Transform', 'Gizmo'], mirror: ['Plane', 'Seam'],
  subdivision: ['Levels', 'Creases'], shell: ['Thickness', 'Rim'], bevel: ['Profile'], array: ['Pattern', 'Placement'],
  splineExtrude: ['Source', 'Parameters'], sweep: ['Source', 'Parameters'], lathe: ['Source', 'Parameters'],
  bend: ['Gizmo', 'Limits'], pathDeform: ['Path', 'Gizmo', 'Placement'], skin: ['Skeleton', 'Weights', 'Pose'],
  uvwMap: ['Mapping', 'Gizmo'],
}

/** Share scalar controls between the complete properties view and each
 * modifier's focused workflow. Descriptor validation and units stay intact. */
function fieldInMode(type: string, mode: string, key: string): boolean {
  if (mode === 'All settings') return true
  if (type === 'shell') return (key === 'rim' || key === 'miterLimit') === (mode === 'Rim')
  if (type === 'bend' || type === 'pathDeform') {
    const inFrame = key.startsWith('center') || key.startsWith('rotate')
    return mode !== 'Path' && inFrame === (mode === 'Gizmo')
  }
  return mode !== 'Source'
}

/** Keep schema-valid draft controls visible when their geometric projection
 * fails. An invalid field shape cannot be passed to the gizmo renderer. */
function uvMapInspectorSettings(settings: Readonly<Record<string, unknown>>,
  committed: Readonly<Record<string, unknown>>): UvMapSettings {
  try { return readUvMapSettings(settings) }
  catch { return readUvMapSettings(committed) }
}

/** Stack storage runs base-to-output; the visible list reverses that order.
 * Each row keeps its stable ID through toggles, moves and Undo. Numerical edits
 * use the shared preview lease, with explicit Commit/Cancel and last-good mesh.
 * Select captures existing component selection at that row's input stage. */
export function ModelModifierStackPanel({ data, object, selection, tool, splineSources, objectArray, onUvGizmoChange, onMeshMode }: {
  data: Model3DData; object: PrimitiveObject; selection: PolyEditSelection | null; tool: Tool; splineSources?: readonly Layer[]
  objectArray?: ModelObjectArrayEntry
  onUvGizmoChange?(gizmo?: UvModifierGizmo): void
  onMeshMode?(mode: PolySelectionMode): void
}) {
  const [activeId, setActiveId] = useState<string>()
  const [activeMode, setActiveMode] = useState<{ id: string; label: string }>()
  const [skinBoneId, setSkinBoneId] = useState('bone_root')
  const records = polyModifierRecords(object), active = records.find(record => record.id === activeId) ?? records.at(-1)
  const pending = tool.value?.kind === 'update' && tool.value.id === active?.id ? tool.value.settings : undefined
  const settings = pending ? { ...active!.settings, ...pending } : active?.settings
  const skinSource = active?.type === 'skin' ? settings?.source as NativeSkinSource | undefined : undefined
  const uvMap = active?.type === 'uvwMap'
  const mode = activeMode && activeMode.id === active?.id ? activeMode.label : uvMap ? 'Mapping' : active?.type === 'skin' ? 'Skeleton' : 'All settings'
  const skinTask = mode.toLowerCase() as 'skeleton' | 'weights' | 'pose'
  const measure = modelMeasurement(data)
  const index = active ? records.indexOf(active) : -1
  const stackFull = records.length >= 32
  const descriptor = active && polyModifierRegistry.get(active.type).descriptor
  const input = uvMap ? evaluatePolyObject(object, index) : undefined
  const inputFingerprint = input ? topologyFingerprint(input.mesh) : ''
  const projectFaces = input ? primitiveUvProjectionFaces(input.mesh) : undefined
  const uvCapture = input ? { fingerprint: inputFingerprint,
    faceIds: selection?.objectId === object.id && selection.mode === 'polygon' && selection.sourceFingerprint === inputFingerprint ? selection.ids : [] } : undefined
  const label = descriptor?.label ?? ''
  const sourceName = object.editableMesh ? 'Editable Mesh' : object.geometry.kind[0].toUpperCase() + object.geometry.kind.slice(1)
  const patch = (changed: Readonly<Record<string, unknown>>) => tool.update({ kind: 'update', id: active!.id, settings: { ...pending, ...changed } })
  return <section aria-label="Modifier stack" data-model-command-preview className={styles.inspector}>
    <label className={styles.row}>
      <span className={styles.heading}>Modifier Stack</span>
      <select aria-label="Add modifier" value="" disabled={tool.active || stackFull && (!objectArray || objectArray.disabled)} className={styles.select} onChange={event => {
        const type = choices.find(item => item.type === event.target.value)?.type
        if (!type) return
        if (type === 'array' && objectArray) {
          if (!objectArray.disabled) objectArray.open()
          return
        }
        const id = tool.add(type)
        if (id) setActiveId(id)
      }}><option value="" disabled>Add modifier…</option>
        {categories.map(category => <optgroup key={category} label={category}>
          {choices.filter(item => item.category === category).map(item => <option key={item.type} value={item.type}
            disabled={item.type === 'array' && objectArray ? objectArray.disabled : stackFull}>
            {item.type === 'array' ? objectArray ? MODEL_OBJECT_ARRAY_LABEL : 'Mesh Array' : item.label}
          </option>)}
        </optgroup>)}
      </select>
    </label>
    <div className={styles.card}>
      <div className={styles.row}><span className={styles.heading}>Output</span>
        {records.length > 0 && <span className={styles.muted}>Evaluates from base to output ↑</span>}
      </div>
      {records.length ? <ol aria-label="Modifier evaluation order" className={styles.stackList}>
        {[...records].reverse().map((record, row) => {
          const name = polyModifierRegistry.get(record.type).descriptor.label
          return <li key={record.id} className={styles.stackRow} data-selected={active?.id === record.id}>
            <label className={styles.stackToggle} title={record.enabled ? `Disable ${name}` : `Enable ${name}`}>
              <input aria-label={`${name} enabled ${record.id}`} type="checkbox" disabled={tool.active} checked={record.enabled}
                onChange={event => tool.execute({ kind: 'toggle', id: record.id, enabled: event.target.checked })} />
            </label>
            <button type="button" disabled={tool.active} aria-pressed={active?.id === record.id} aria-label={`Inspect ${name} ${record.id}`}
              className={styles.stackName} onClick={() => setActiveId(record.id)}>
              <span className={styles.stackIndex} aria-hidden="true">{records.length - row}</span><span>{name}</span>
            </button>
          </li>
        })}
      </ol> : <p className={styles.muted}>Add a modifier to change this mesh.</p>}
      <p className={styles.stackEnd}><strong>Base</strong> {sourceName}</p>
    </div>
    {active && settings && <fieldset className={styles.settings}>
      <legend>{label} settings</legend>
      <div className={styles.actions}>
        <button type="button" className={button} disabled={tool.active || index === records.length - 1} aria-label={`Move ${label} toward output ${active.id}`}
          onClick={() => tool.execute({ kind: 'move', id: active.id, direction: 1 })}>↑ Toward output</button>
        <button type="button" className={button} disabled={tool.active || index === 0} aria-label={`Move ${label} toward base ${active.id}`}
          onClick={() => tool.execute({ kind: 'move', id: active.id, direction: -1 })}>↓ Toward base</button>
        <button type="button" className={button} disabled={tool.active} aria-label={`Remove ${label} ${active.id}`}
          onClick={() => tool.execute({ kind: 'remove', id: active.id })}>Remove</button>
      </div>
      <label className={styles.row}>{active.type === 'skin' ? 'Skin task' : 'Submode'}
        <select className={styles.select} aria-label={active.type === 'skin' ? 'Skin task' : 'Modifier submode'} value={active.type === 'skin' ? skinTask : mode}
          disabled={tool.active && !uvMap} onChange={event => {
            const value = event.target.value
            const label = active.type === 'skin' ? value[0].toUpperCase() + value.slice(1) : value
            setActiveMode({ id: active.id, label })
            if (active.type === 'editPoly' && editPolyModes[label]) onMeshMode?.(editPolyModes[label])
          }}>
          {!uvMap && active.type !== 'skin' && <option>All settings</option>}
          {modifierModes[active.type]?.map(label => <option key={label} value={active.type === 'skin' ? label.toLowerCase() : label}>{label}</option>)}
        </select>
      </label>
      {uvMap && input && projectFaces && <ModelUvMapModifierSettings id={active.id}
        settings={uvMapInspectorSettings(settings, active.settings)} faces={projectFaces}
        channels={input.uv.channels} measure={measure} capture={uvCapture} allowXyz
        mode={mode === 'Gizmo' ? 'gizmo' : 'mapping'} onChange={patch} onGizmoChange={onUvGizmoChange} />}
      {descriptor && ['shell', 'bevel', 'splineExtrude', 'sweep', 'lathe', 'bend', 'pathDeform'].includes(active.type) && <ModelModifierFields
        descriptor={{ ...descriptor, fields: descriptor.fields.filter(field => fieldInMode(active.type, mode, field.key)) }}
        settings={settings} measure={measure} onChange={patch} />}
      {['splineExtrude', 'sweep', 'lathe', 'pathDeform'].includes(active.type) && ['All settings', 'Source', 'Path'].includes(mode) && <ModelCurveSourceControls kind={active.type} settings={settings} sources={splineSources} nativeShapes={active.type === 'lathe' ? undefined : data.shapes?.objects} measure={measure} onChange={patch} />}
      {skinSource && <>
        <ModelNativeSkinSettings source={skinSource} mesh={evaluatePolyObject(object, index).mesh} measure={measure}
          task={skinTask} boneId={resolveNativeBone(skinSource, skinBoneId).id} onBone={setSkinBoneId} onChange={source => patch({ source })} />
      </>}
      {active.type === 'array' && <><p>Mesh-local occurrences · source included · independent topology</p><ModelArrayFields settings={settings} measure={measure} onChange={patch} part={mode === 'Pattern' ? 'pattern' : mode === 'Placement' ? 'placement' : undefined} /></>}
      {active.type === 'optimize' && <ModelOptimizeSettings object={object} id={active.id} settings={settings as OptimizeSettings} selection={selection} patch={patch}/>}
      {active.type === 'subdivision' && <ModelSubdivisionSettings object={object} id={active.id} settings={settings} selection={selection} tool={tool} part={mode === 'Levels' ? 'levels' : mode === 'Creases' ? 'creases' : undefined} />}
      {active.type === 'mirror' && <ModelMirrorSettings object={object} id={active.id} settings={settings} measure={measure} tool={tool} onChange={patch} part={mode === 'Plane' ? 'plane' : mode === 'Seam' ? 'seam' : undefined} />}
      {active.type === 'xform' && (['translation', 'rotation', 'scale', 'pivot', 'gizmoRotation'] as const)
        .filter(field => mode === 'All settings' || (field === 'pivot' || field === 'gizmoRotation') === (mode === 'Gizmo')).map(field => {
        const vector = settings[field] as ModelVector, limits = xformFieldLimits(field)
        const length = field === 'translation' || field === 'pivot', label = field === 'gizmoRotation' ? 'Gizmo rotation' : field[0].toUpperCase() + field.slice(1)
        return <div key={field} className="space-y-1"><h4 className="text-slate-400">{label}{length ? ` · ${measure.unit}` : field.includes('otation') ? ' · degrees' : ''}</h4>
          {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`${label} ${axis.toUpperCase()}`}
            value={length ? fromModelMeters(vector[axis], measure) : vector[axis]}
            min={length ? fromModelMeters(limits.min, measure) : limits.min}
            max={length ? fromModelMeters(limits.max, measure) : limits.max} step={field === 'scale' ? .1 : 1}
            onChange={value => patch({ ...settings, [field]: { ...vector, [axis]: length ? toModelMeters(value, measure) : value } })} />)}
        </div>
      })}
      {active.type === 'select' && <>
        <p>{(settings.vertexIds as readonly string[]).length} vertices · hard mask (0 / 1)</p>
        <div className={styles.actions}><button type="button" className={button} disabled={tool.active || !selection?.ids.length} onClick={() => {
          try { tool.execute({ kind: 'select', id: active.id, vertexIds: polySelectionVertexIds(objectMeshSnapshot(object), selection!) }) }
          catch (error) { tool.reportError(error) }
        }}>Capture mesh selection</button>
        <button type="button" className={button} disabled={tool.active} onClick={() => {
          try { tool.execute({ kind: 'select', id: active.id, vertexIds: evaluatePolyObject(object, records.indexOf(active)).mesh.vertices.map(vertex => vertex.id) }) }
          catch (error) { tool.reportError(error) }
        }}>Select all</button>
        <button type="button" className={button} disabled={tool.active} onClick={() => tool.execute({ kind: 'select', id: active.id, vertexIds: [] })}>Select none</button></div>
      </>}
      {active.type === 'editPoly' && <>
        <p>{(settings.source as EditPolySource).operations.length} operations · Native mesh tools append to an enabled tail Edit Poly.</p>
        {(settings.source as EditPolySource).operations.map((operation, i) => ({ operation, i }))
          .filter(({ operation }) => !editPolyModes[mode] || operation.mode === editPolyModes[mode])
          .map(({ operation, i }) => operation.kind === 'extrude-face' || operation.kind === 'inset-face' ? <ModelNumber key={operation.id} label={`${operation.kind === 'inset-face' ? 'Inset' : 'Extrude'} ${i + 1} (${measure.unit})`}
          value={fromModelMeters(operation.parameters.distance, measure)} onChange={value => {
            const source = settings.source as EditPolySource
            patch({ source: { ...source, operations: source.operations.map(item => item === operation ? { ...operation, parameters: { distance: toModelMeters(value, measure) } } : item) } })
          }} /> : operation.kind === 'move-vertices'
          ? <p key={operation.id}>Move vertices {i + 1} · {operation.selectionIds.length} affected</p>
          : <p key={operation.id} className="break-all">{editPolyOperationLabels[operation.kind]} {i + 1}
            {' · '}{operation.kind === 'target-weld' ? operation.selectionIds.join(' → ') : `${operation.selectionIds.length} selected`}</p>)}
      </>}
    </fieldset>}
    {tool.active && <ModelEditPreviewActions toolName="modifier" error={tool.error} commit={tool.commit} cancel={tool.cancel} />}
    {active && !tool.active && <details className={styles.details}>
      <summary>Apply to mesh</summary>
      <p className={styles.muted}>Bake the selected modifier and all stages below it, or bake the entire stack.</p>
      <div className={`${styles.actions} mt-2`}>
        <button type="button" className={button} onClick={() => tool.execute({ kind: 'applyThrough', id: active.id })}>Apply through selected</button>
        <button type="button" className={button} onClick={() => tool.execute({ kind: 'collapse' })}>Collapse all</button>
      </div>
    </details>}
  </section>
}
