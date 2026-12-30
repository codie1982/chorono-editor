'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { detailButton } from '../DetailWorkspaceShell'
import styles from './ModelTaskWorkspace.module.css'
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
import { ModelLookAtSettings } from './ModelLookAtSettings'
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

interface Choice { key: string; label: string; shortName?: string; refs: ModelSelection[]; axis?: LookAtAxis; frozen?: boolean }

/** Enumerate actual scene pivots by stable ID. The paired entry uses the Face
 * binding and its signed H × V basis, independent of names and model species. */
function choices(data: Model3DData, lookup: ModelResourceLookup, selected: readonly ModelSelection[]) {
  const objects: Choice[] = [], groups: Choice[] = [], frames: Choice[] = []
  const add = (instanceId: string, nodeId: string, label: string, frozen?: boolean, shortName = label) => {
    const ref = { instanceId, nodeId }
    objects.push({ key: modelSelectionKey(ref), label, shortName, refs: [ref], frozen })
  }
  for (const o of data.sceneObjects?.objects ?? []) add(SCENE_OBJECT_SELECTION_INSTANCE, o.id, o.name + ' · ' + o.kind, o.frozen, o.name)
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
      } else add(id, node.id, (pose.name || node.name || node.kind) + ' · ' + instance.name + ' / ' + node.id, instance.frozen || pose.frozen, pose.name || node.name || node.id)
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

/** The Inspector is a shortcut. The shared dock owns visibility, placement
 * and detached windows, so each scene has one editable Look At surface. */
export function ModelLookAtLauncher({ count, onOpen }: { count: number; onOpen(): void }) {
  return <button type="button" className={detailButton + ' flex w-full min-w-0 items-center gap-2'} onClick={onOpen}>
    <WelcomeIcon name="link" size={14} />
    <span className="flex-1 text-left">Link · Look At</span>
    {count > 0 && <span>{count} active</span>}
    <WelcomeIcon name="chevron" size={14} />
  </button>
}

/** Edit one scene constraint or a shared target as one Undo command. The
 * sampled pose supplies initial pivots, parent frames and local corrections. */
export function ModelLookAtPanel({ data, sampled, primary, lookup, selection, selections, disabled, edit, select, changeWeight, driven, protectedPaths }: Props) {
  const inventory = !primary?.isExplicitEmptyScene ? primary?.inventory : undefined
  const base = useMemo(() => inventory ? withModelContent(data, inventory) : data, [data, inventory])
  const { objects, sources, parents } = useMemo(() => choices(base, lookup, selections), [base, lookup, selections])
  const [sourceId, setSource] = useState('')
  const [targetId, setTarget] = useState('')
  const [axis, setAxis] = useState<LookAtAxis>()
  const [issue, setIssue] = useState<string>()
  const errorRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (issue) errorRef.current?.focus() }, [issue])
  const links = data.lookAt?.links ?? []
  const picked = selection && modelSelectionKey(selection)
  const source = sources.find(o => o.key === sourceId) ?? sources.find(o => o.key === picked && !o.frozen)
    ?? sources.find(o => !o.frozen)
  const previous = links.find(l => source?.refs.some(ref => modelSelectionKey(ref) === modelSelectionKey(l.source)))
  const direction = axis ?? previous?.axis ?? source?.axis ?? '+Z'
  const options = objects.filter(o => !source?.refs.some(ref => modelSelectionKey(ref) === o.key))
  // Undo can remove a newly created Point, or restore a previous target.
  // Prefer an explicit draft only while it still resolves in this scene.
  const savedTarget = previous ? modelSelectionKey(previous.target) : picked
  const target = options.find(o => o.key === targetId) ?? options.find(o => o.key === savedTarget)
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
    const error = edit('Link Look At', current => {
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
    setIssue(error)
    if (!error) {
      // The history snapshot now owns both values. Leaving a local override
      // here masks Undo/Redo and can write the wrong axis on the next edit.
      setAxis(undefined)
      setTarget('')
    }
  }
  const option = (item: Choice) => <option key={item.key} value={item.key}>{item.label}</option>
  const byId = new Map(objects.map(o => [o.key, o]))
  return <fieldset aria-label="Look At" disabled={disabled} className={styles.panel}>
    <div className={styles.section}>
      <label className={styles.field}>Source
        <SelectControl aria-label="Source" className="w-full" value={source?.key ?? ''} disabled={!source}
          title={source?.label} onChange={event => choose(event.target.value)}>
          {!source && <option value="">No editable source</option>}
          {sources.map(o => <option key={o.key} value={o.key} disabled={o.frozen}>{o.label}{o.frozen && ' (locked)'}</option>)}
        </SelectControl>
      </label>
      {!source && <p className={styles.muted}>Add an object or unlock a source to link it.</p>}
      <label className={styles.field}>Target
        <SelectControl aria-label="Target" className="w-full" value={target?.key ?? ''} title={target?.label}
          onChange={event => { setTarget(event.target.value); setIssue(undefined) }}>
          <option value="" disabled>Choose a target</option>
          {options.map(option)}
        </SelectControl>
      </label>
      <div className="flex min-w-0 flex-wrap gap-2">
        <button type="button" className={detailButton + ' grow'} onClick={createPoint}>+ Point</button>
        <button type="button" className={detailButton + ' grow'} disabled={!target || target.frozen}
          onClick={() => target && select(target.refs[0])}>Select target</button>
      </div>
      {point && <label className={styles.field}>Point space
        <SelectControl aria-label="Point space" className="w-full" disabled={point.frozen}
          value={point.parent ? modelSelectionKey(point.parent) : ''} onChange={event => setParent(event.target.value)}>
          <option value="">World</option>
          {parents.map(option)}
        </SelectControl>
      </label>}
    </div>
    <ModelLookAtSettings key={JSON.stringify([source?.key, previous?.up, previous?.limits, previous?.offset])}
      previous={previous} axis={direction} changeAxis={setAxis} disabled={!source || source.frozen || !target} save={save} />
    {issue && <p ref={errorRef} tabIndex={-1} role="alert" className="break-words text-amber-200">{issue}</p>}
    {!!links.length && <section className={styles.section}>
      <h3>Active links ({links.length})</h3>
      <ul aria-label="Active Look At links" className="grid min-w-0 gap-3">
        {links.map(link => {
          const key = modelSelectionKey(link.source), path = lookAtWeightPath(link.source)
          const from = byId.get(key), to = byId.get(modelSelectionKey(link.target))
          const name = from?.label ?? link.source.nodeId
          const description = name + ' (' + link.axis + ') → ' + (to?.label ?? link.target.nodeId)
          const active = !!source?.refs.some(ref => modelSelectionKey(ref) === key)
          return <li className="grid min-w-0 gap-1" key={key} aria-label={description}>
            <div className="flex min-w-0 items-center gap-2">
              <button type="button" className={styles.listButton + ' flex-1'} aria-label={'Edit ' + description}
                title={description} aria-pressed={active} onClick={() => choose(key)}>
                <span className="truncate">{from?.shortName ?? link.source.nodeId}</span>
                <WelcomeIcon name="chevron" size={12} />
                <span className="truncate">{to?.shortName ?? link.target.nodeId}</span>
              </button>
              <button type="button" disabled={from?.frozen} aria-label={'Unlink ' + name} className={detailButton}
                onClick={() => setIssue(protectedPaths.has(path) ? 'Remove the Weight keys before unlinking Look At.'
                  : edit('Unlink Look At', d => unlinkModelLookAt(d, link.source)))}>Unlink</button>
            </div>
            <ModelNumber label="Weight" keyPath={path} value={weightLink(sampled, path)?.weight ?? link.weight ?? 1}
              min={0} max={1} step={.01} resetValue={1} disabled={from?.frozen}
              onChange={value => changeWeight(path, value)} />
            {driven.has(path) && <span className={styles.muted}>Driven by Wire Parameters</span>}
          </li>
        })}
      </ul>
    </section>}
  </fieldset>
}
