'use client'

import { useMemo, useState } from 'react'
import { withModelContent } from '@/lib/model3d/content/modelContent'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup, ModelSelection } from '@/lib/model3d/inspection/types'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { addSceneObject, SCENE_OBJECT_SELECTION_INSTANCE } from '@/lib/model3d/source/modelSceneObjects'
import { linkModelLookAt, unlinkModelLookAt, LOOK_AT_AXES, type LookAtAxis } from '@/lib/model3d/links/modelLookAt'
import { checkLookAtHierarchy } from '@/lib/model3d/links/applyModelLookAt'

interface Props {
  data: Model3DData
  sampled: Model3DData
  primary?: Model3DResource
  lookup: ModelResourceLookup
  selection?: ModelSelection
  selections: readonly ModelSelection[]
  disabled: boolean
  edit(label: string, change: (source: Model3DData) => Model3DData): string | undefined
  select(target: ModelSelection): void
}

interface Choice { key: string; label: string; refs: ModelSelection[]; axis?: LookAtAxis; frozen?: boolean }

/** Enumerate actual scene pivots by stable ID. The paired entry uses the Face
 * binding and its signed H × V basis, independent of names and model species. */
function choices(data: Model3DData, lookup: ModelResourceLookup, selected: readonly ModelSelection[]) {
  const objects: Choice[] = [], groups: Choice[] = []
  const add = (instanceId: string, nodeId: string, label: string, frozen?: boolean) => {
    const ref = { instanceId, nodeId }
    objects.push({ key: modelSelectionKey(ref), label, refs: [ref], frozen })
  }
  for (const o of data.sceneObjects?.objects ?? []) add(SCENE_OBJECT_SELECTION_INSTANCE, o.id, o.name + ' · ' + o.kind)
  for (const o of data.modeling?.objects ?? []) add(PRIMITIVE_SELECTION_INSTANCE, o.id, o.name, o.frozen)
  for (const o of data.shapes?.objects ?? []) add(SHAPE_SELECTION_INSTANCE, o.id, o.name, o.frozen)
  for (const [id, instance] of Object.entries(data.content?.instances ?? {})) {
    const inventory = lookup(instance.assetId)?.inventory
    if (!inventory?.nodes.length) continue
    add(id, MODEL_INSTANCE_NODE_ID, instance.name, instance.frozen)
    const eyes = instance.face?.eyes
    if (eyes?.leftId && eyes.rightId) {
      const refs = [eyes.leftId, eyes.rightId].map(nodeId => ({ instanceId: id, nodeId }))
      const h = 'xyz'.indexOf(eyes.horizontal.axis), v = 'xyz'.indexOf(eyes.vertical.axis)
      const sign = ((h + 1) % 3 === v ? 1 : -1) * (eyes.focus?.forward ?? -1)
      const axis = eyes.focus ? (sign > 0 ? '+' : '-') + 'XYZ'[3 - h - v] as LookAtAxis : '+Z'
      groups.push({ key: 'eyes:' + id, refs, axis, label: 'Both eyes · ' + instance.name,
        frozen: instance.frozen || refs.some(ref => instance.nodes[ref.nodeId]?.frozen) })
    }
    for (const node of inventory.nodes) {
      const pose = instance.nodes[node.id]
      if (pose) add(id, node.id, (pose.name || node.name || node.kind) + ' · ' + instance.name + ' / ' + node.id, instance.frozen || pose.frozen)
    }
  }
  const labels = new Set<string>()
  for (const o of objects) {
    const label = o.label
    if (labels.has(label)) o.label += ' · ' + o.refs[0].instanceId + '/' + o.refs[0].nodeId
    labels.add(label)
  }
  const sources = objects.filter(item => item.refs[0].instanceId !== SCENE_OBJECT_SELECTION_INSTANCE)
  const refs = selected.filter(ref => sources.some(item => !item.frozen && item.key === modelSelectionKey(ref)))
  if (refs.length > 1) groups.unshift({ key: 'selected', label: 'Selected objects (' + refs.length + ')', refs })
  return { objects, sources: [...groups, ...sources] }
}

const input = 'block min-h-9 w-full min-w-0 rounded border border-slate-600 bg-slate-800 px-2 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'
const button = input + ' hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed'

/** Keep the imported node menus unmounted while collapsed. Expanding, picking
 * and selecting a target are view state and never mutate a project. */
export function ModelLookAtPanel(props: Props) {
  const [open, setOpen] = useState(false)
  const count = props.data.lookAt?.links.length ?? 0
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}
    className="min-w-0 rounded border border-slate-700 bg-slate-950/30 text-xs text-slate-200">
    <summary className="cursor-pointer px-2 py-2.5 font-semibold text-sky-200 hover:bg-slate-800 focus-visible:outline focus-visible:outline-sky-300">
      Link · Look At{count > 0 && <span className="float-right font-normal">{count} active</span>}
    </summary>
    {open && <LookAtFields {...props} />}
  </details>
}

/** Edit one scene constraint or a shared target as one Undo command. The
 * preview pose is only read when computing a new helper's starting position. */
function LookAtFields({ data, sampled, primary, lookup, selection, selections, disabled, edit, select }: Props) {
  const inventory = !primary?.isExplicitEmptyScene ? primary?.inventory : undefined
  const base = useMemo(() => inventory ? withModelContent(data, inventory) : data, [data, inventory])
  const { objects, sources } = useMemo(() => choices(base, lookup, selections), [base, lookup, selections])
  const [sourceId, setSource] = useState('')
  const [targetId, setTarget] = useState('')
  const [axis, setAxis] = useState<LookAtAxis>()
  const [issue, setIssue] = useState<string>()
  const links = data.lookAt?.links ?? []
  const picked = selection && modelSelectionKey(selection)
  const source = sources.find(o => o.key === sourceId) ?? sources.find(o => o.key === picked && !o.frozen)
    ?? sources.find(o => !o.frozen)
  const previous = links.find(l => source?.refs.some(ref => modelSelectionKey(ref) === modelSelectionKey(l.source)))
  const direction = axis ?? previous?.axis ?? source?.axis ?? '+Z'
  const options = objects.filter(o => !source?.refs.some(ref => modelSelectionKey(ref) === o.key))
  const target = options.find(o => o.key === (targetId || (selection?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE
    ? picked : previous && modelSelectionKey(previous.target))))
  const choose = (key: string) => {
    setSource(key); setAxis(undefined); setTarget(''); setIssue(undefined)
  }
  const createPoint = () => {
    const id = 'point_' + crypto.randomUUID().replaceAll('-', '')
    const error = edit('Add Look At Point', current => {
      const position = source && primary?.inspector?.lookAtPoint
        ? primary.inspector.lookAtPoint(sampled, source.refs, direction, lookup)
        : { ...sampled.position, z: sampled.position.z + 1 }
      const count = current.sceneObjects?.objects.filter(o => o.kind === 'point').length ?? 0
      return addSceneObject(current, { id, name: 'Point ' + (count + 1), kind: 'point', position })
    })
    setIssue(error)
    if (!error) setTarget(modelSelectionKey({ instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: id }))
  }
  const save = () => {
    if (!source || !target) return
    setIssue(edit('Link Look At', current => {
      const imported = [...source.refs, ...target.refs].some(ref => ref.instanceId === 'primary')
      const model = imported && inventory ? withModelContent(current, inventory) : current
      const next = linkModelLookAt(model, source.refs, target.refs[0], direction)
      checkLookAtHierarchy(next, owner => lookup(next.content!.instances[owner].assetId)?.inventory)
      return next
    }))
  }
  const option = (item: Choice) => <option key={item.key} value={item.key}>{item.label}</option>
  const label = (ref: ModelSelection) => objects.find(item => item.key === modelSelectionKey(ref))?.label ?? ref.nodeId
  return <fieldset aria-label="Look At" disabled={disabled} className="min-w-0 space-y-2 border-t border-slate-700 p-2">
    <label className="block space-y-1"><span>Source</span>
      <select aria-label="Source" className={input} value={source?.key ?? ''} onChange={e => choose(e.target.value)}>
        {sources.map(o => <option key={o.key} value={o.key} disabled={o.frozen}>{o.label}{o.frozen && ' (locked)'}</option>)}
      </select>
    </label>
    <label className="block space-y-1"><span>Target</span>
      <select aria-label="Target" className={input} value={target?.key ?? ''} onChange={e => { setTarget(e.target.value); setIssue(undefined) }}>
        <option value="" disabled>Choose a target</option>
        {options.map(option)}
      </select>
    </label>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={button} onClick={createPoint}>+ Point</button>
      <button type="button" className={button} disabled={!target || target.frozen} onClick={() => target && select(target.refs[0])}>Select target</button>
    </div>
    <label className="flex items-center justify-between gap-2">Local forward
      <select aria-label="Local forward" className={input + ' max-w-[45%]'} value={direction} onChange={e => setAxis(e.target.value as LookAtAxis)}>
        {LOOK_AT_AXES.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    <p className="leading-relaxed text-slate-300">{source ? 'Only rotation follows the target. Unlink to restore the sampled pose.' : 'Add an object or unlock a source to link it.'}</p>
    {issue && <p role="alert" className="break-words text-rose-300">{issue}</p>}
    <button type="button" onClick={save} disabled={!source || source.frozen || !target}
      className={button + ' border-sky-500 bg-sky-900 font-semibold hover:bg-sky-800'}>{previous ? 'Update Look At' : 'Link Look At'}</button>
    <ul aria-label="Active Look At links" aria-live="polite">
      {links.map(link => <li className="flex min-w-0 items-center gap-1 border-t border-slate-700 py-1" key={modelSelectionKey(link.source)}>
        <button type="button" className="min-h-9 min-w-0 flex-1 break-words text-left hover:text-sky-200"
          onClick={() => choose(modelSelectionKey(link.source))}>{label(link.source)} ({link.axis}) → {label(link.target)}</button>
        <button type="button" aria-label={'Unlink ' + label(link.source)} className="min-h-9 rounded px-2 text-rose-200 hover:bg-slate-800"
          onClick={() => setIssue(edit('Unlink Look At', d => unlinkModelLookAt(d, link.source)))}>Unlink</button>
      </li>)}
    </ul>
  </fieldset>
}
