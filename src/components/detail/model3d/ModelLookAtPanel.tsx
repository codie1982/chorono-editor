'use client'

import { useMemo, useState } from 'react'
import { withModelContent } from '@/lib/model3d/content/modelContent'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup, ModelSelection } from '@/lib/model3d/inspection/types'
import { MODEL_INSTANCE_NODE_ID, modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { addSceneObject, SCENE_OBJECT_SELECTION_INSTANCE } from '@/lib/model3d/source/modelSceneObjects'
import { linkModelLookAt, unlinkModelLookAt, setPointSpace, type LookAtSettings, type LookAtAxis } from '@/lib/model3d/links/modelLookAt'
import { checkLookAtHierarchy } from '@/lib/model3d/links/applyModelLookAt'

import { lookAtWeightPath, weightLink } from '@/lib/model3d/links/lookAtWeight'
import { pointInFrame } from '@/lib/model3d/links/pointFrame'
import { ModelLookAtSettings, lookAtInput as input, lookAtButton as button } from './ModelLookAtSettings'
import { ModelNumber } from './ModelNumber'

interface Props {
  protectedPaths: ReadonlySet<string>
  driven: ReadonlySet<string>
  changeWeight(path: string, value: number): void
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
  const objects: Choice[] = [], groups: Choice[] = [], frames: Choice[] = []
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
      // Sparse projects store overrides for edited nodes only. A Point may
      // also inherit an unedited bone without creating a transform override.
      if (!pose) {
        const ref = { instanceId: id, nodeId: node.id }
        frames.push({ key: modelSelectionKey(ref), refs: [ref], label: (node.name || node.kind) + ' · ' + instance.name + ' / ' + node.id })
      } else add(id, node.id, (pose.name || node.name || node.kind) + ' · ' + instance.name + ' / ' + node.id, instance.frozen || pose.frozen)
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
  return { objects, sources: [...groups, ...sources], parents: [...sources, ...frames] }
}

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
 * sampled pose supplies initial pivots, parent frames and local corrections. */
function LookAtFields({ data, sampled, primary, lookup, selection, selections, disabled, edit, select, changeWeight, driven, protectedPaths }: Props) {
  const inventory = !primary?.isExplicitEmptyScene ? primary?.inventory : undefined
  const base = useMemo(() => inventory ? withModelContent(data, inventory) : data, [data, inventory])
  const { objects, sources, parents } = useMemo(() => choices(base, lookup, selections), [base, lookup, selections])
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
  const choose = (key: string, target = '') => {
    setSource(key); setAxis(undefined); setTarget(target); setIssue(undefined)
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
  const pivot = target?.refs[0].instanceId === SCENE_OBJECT_SELECTION_INSTANCE
    ? base.sceneObjects?.objects.find(o => o.id === target.refs[0].nodeId) : undefined
  const point = pivot?.kind === 'point' ? pivot : undefined
  const setParent = (key: string) => {
    if (!point) return
    setIssue(edit('Change Point space', current => {
      if (Array.from(protectedPaths).some(path => path.startsWith('model3d.sceneObjects.objectsById.' + point.id + '.position.')))
        throw Error('Remove the Point position keys and inputs before changing its space.')
      const parent = parents.find(o => o.key === key)?.refs[0]
      const model = parent?.instanceId === 'primary' && inventory ? withModelContent(current, inventory) : current
      const frame = (ref?: ModelSelection) => {
        if (!ref) return
        if (!primary?.inspector?.pointParentMatrix) throw Error('Load the parent before changing space.')
        return primary.inspector.pointParentMatrix(inventory ? withModelContent(sampled, inventory) : sampled, ref, lookup)
      }
      const world = pointInFrame(point.position, frame(point.parent))
      const next = setPointSpace(model, point.id, pointInFrame(world, frame(parent), true), parent)
      checkLookAtHierarchy(next, owner => lookup(next.content!.instances[owner].assetId)?.inventory)
      return next
    }))
  }
  const save = (settings: LookAtSettings, keep: boolean) => {
    if (!source || !target) return
    setIssue(undefined)
    return edit('Link Look At', current => {
      const imported = [...source.refs, ...target.refs].some(ref => ref.instanceId === 'primary')
      const model = imported && inventory ? withModelContent(current, inventory) : current
      const existing = (ref: ModelSelection) => weightLink(model, lookAtWeightPath(ref))
      const binding = (ref: ModelSelection): LookAtSettings => {
        const old = existing(ref)
        const reuse = keep && old?.offset && old.axis === direction && old.up === settings.up && modelSelectionKey(old.target) === target.key
        return { ...settings, ...(old?.weight !== undefined && { weight: old.weight }), ...(reuse && { offset: old.offset }) }
      }
      const next = linkModelLookAt(model, source.refs, target.refs[0], direction, binding)
      checkLookAtHierarchy(next, owner => lookup(next.content!.instances[owner].assetId)?.inventory)
      if (!keep) return next
      const capture = new Set(source.refs.filter(ref => !binding(ref).offset).map(modelSelectionKey))
      if (!capture.size) return next
      const pose = inventory ? withModelContent(sampled, inventory) : sampled
      const candidate = linkModelLookAt(pose, source.refs, target.refs[0], direction, binding)
      const offsets = primary?.inspector?.captureLookAtOffsets?.(candidate, capture, lookup)
      if (!offsets || offsets.size !== capture.size) throw Error('Load the linked objects to capture their offsets.')
      return linkModelLookAt(model, source.refs, target.refs[0], direction, ref => {
        const offset = offsets.get(modelSelectionKey(ref))
        return offset ? { ...binding(ref), offset } : binding(ref)
      })
    })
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
    {point && <label className="block space-y-1"><span>Point space</span>
      <select aria-label="Point space" className={input} disabled={point.frozen} value={point.parent ? modelSelectionKey(point.parent) : ''}
        onChange={event => setParent(event.target.value)}>
        <option value="">World</option>
        {parents.map(option)}
      </select>
    </label>}
    {!source && <p className="text-slate-300">Add an object or unlock a source to link it.</p>}
    {issue && <p role="alert" className="break-words text-rose-300">{issue}</p>}
    <ModelLookAtSettings key={JSON.stringify([source?.key, previous?.up, previous?.limits, previous?.offset])}
      previous={previous} axis={direction} changeAxis={setAxis} disabled={!source || source.frozen || !target} save={save} />
    <ul aria-label="Active Look At links">
      {links.map(link => {
        const path = lookAtWeightPath(link.source)
        const locked = objects.find(item => item.key === modelSelectionKey(link.source))?.frozen
        return <li className="min-w-0 space-y-1 border-t border-slate-700 py-2" key={modelSelectionKey(link.source)}>
        <div className="flex min-w-0 items-center gap-1">
        <button type="button" className="min-h-9 min-w-0 flex-1 break-words text-left hover:text-sky-200"
          onClick={() => choose(modelSelectionKey(link.source), modelSelectionKey(link.target))}>{label(link.source)} ({link.axis}) → {label(link.target)}</button>
        <button type="button" disabled={locked} aria-label={'Unlink ' + label(link.source)} className="min-h-9 rounded px-2 text-rose-200 hover:bg-slate-800"
          onClick={() => setIssue(protectedPaths.has(path) ? 'Remove the Weight keys before unlinking Look At.'
            : edit('Unlink Look At', d => unlinkModelLookAt(d, link.source)))}>Unlink</button>
        </div>
        <ModelNumber label="Weight" keyPath={path} value={weightLink(sampled, path)?.weight ?? link.weight ?? 1}
          min={0} max={1} step={.01} resetValue={1} disabled={locked || driven.has(path)}
          onChange={value => changeWeight(path, value)} />
      </li>})}
    </ul>
  </fieldset>
}
