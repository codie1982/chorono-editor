'use client'

import { FACE_LABELS } from '@/lib/model3d/animation/modelTrackPresentation'
import { useState } from 'react'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import { FACE_MORPH_CHANNELS, hasFaceBinding, neutralFaceValues,
  type FaceAxis, type FaceMorphChannel, type FaceRotation, type ModelFaceSettings, type ModelFaceSource } from '@/lib/model3d/face/modelFaceSource'
import { FaceLookPad } from './FaceLookPad'
import { ModelFaceTools } from './ModelFaceTools'
import { ModelNumber } from '../ModelNumber'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

const defaultHorizontal: FaceRotation = { axis: 'y', degrees: 25 }
const defaultVertical: FaceRotation = { axis: 'x', degrees: 20 }
const axisOptions = ['x', 'y', 'z'] as const
const defaultFace: ModelFaceSettings = { morphs: {}, values: neutralFaceValues() }

/** Configure imported bindings in a disclosure and keep the mapped face
 * controls within reach. All writes enter the host's preview/Undo path. */
export function ModelFaceControls({ nodes, test, saved, onTest, onSave, onClear }: {
  nodes: readonly ModelNodeInfo[]; test?: ModelFaceSettings; saved?: ModelFaceSource
  onTest(value: ModelFaceSettings): void; onSave(value: ModelFaceSettings | null): void; onClear(): void
}) {
  const [error, setError] = useState('')
  const value = test ?? saved ?? defaultFace
  const bones = nodes.filter(node => node.kind === 'Bone')
  const morphChoices = nodes.flatMap(node => (node.morphTargets ?? []).map(({ index, name }) => ({
    nodeId: node.id, index, label: `${node.name} · ${name}`,
  })))
  const eyes = value.eyes ?? { horizontal: defaultHorizontal, vertical: defaultVertical }
  const focus = eyes.focus
  const canSave = hasFaceBinding(value)
  /** Report binding validation locally and keep the prior preview if refused. */
  const edit = (next: ModelFaceSettings) => {
    try { onTest(next); setError('') }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Convert the select's stable embedded node/index key, never a display label. */
  const mapMorph = (channel: FaceMorphChannel, key: string) => {
    const morphs = { ...value.morphs }
    const selected = morphChoices.find(target => `${target.nodeId}:${target.index}` === key)
    if (selected) morphs[channel] = { nodeId: selected.nodeId, index: selected.index }
    else delete morphs[channel]
    edit({ ...value, morphs, values:{...neutralFaceValues(),...value.values} })
  }
  if (!bones.length && !morphChoices.length && !test && !saved) return null
  return <section aria-label="Face controls" className={styles.section}>
    <details className={rigStyles.bindings}>
      <summary>Face bindings</summary>
      <div className={rigStyles.bindingFields}>
        {!!bones.length && <>
          <BoneSelect label="Jaw bone" value={value.jaw?.nodeId} nodes={bones}
            onChange={nodeId => edit({ ...value, jaw: nodeId ? { axis: 'x', degrees: 30, ...value.jaw, nodeId } : undefined })} />
          {value.jaw && <RotationInputs label="Jaw" value={value.jaw} max={90}
            onChange={rotation => edit({ ...value, jaw: { nodeId: value.jaw!.nodeId, ...rotation } })} />}
          <BoneSelect label="Left eye bone" value={eyes.leftId} nodes={bones}
            onChange={leftId => edit({ ...value, eyes: { ...eyes, leftId } })} />
          <BoneSelect label="Right eye bone" value={eyes.rightId} nodes={bones}
            onChange={rightId => edit({ ...value, eyes: { ...eyes, rightId } })} />
          {(eyes.leftId || eyes.rightId) && <>
            <RotationInputs label="Horizontal look" value={eyes.horizontal} max={60} unavailable={eyes.vertical.axis}
              onChange={horizontal => edit({ ...value, eyes: { ...eyes, horizontal } })} />
            <RotationInputs label="Vertical look" value={eyes.vertical} max={60} unavailable={eyes.horizontal.axis}
              onChange={vertical => edit({ ...value, eyes: { ...eyes, vertical } })} />
            {eyes.leftId && eyes.rightId && <BoneSelect label="Near focus target" value={focus?.nodeId}
              nodes={nodes.filter(n=>n.id!==eyes.leftId && n.id!==eyes.rightId)}
              onChange={nodeId=>edit({...value,eyes:{...eyes,focus:nodeId ? {nodeId,forward:focus?.forward ?? -1,
                offset:focus?.offset ?? {x:0,y:0,z:0}} : undefined},values:{...value.values,eyeFocus:0}})}/>}
            {focus && <>
              <label><input type="checkbox" checked={focus.forward===-1} onChange={e=>edit({...value,
                eyes:{...eyes,focus:{...focus,forward:e.target.checked ? -1 : 1}}})}/> Reverse forward axis</label>
              {axisOptions.map(axis=><ModelNumber key={axis} label={'Target '+axis} unit="local" min={-1e6} max={1e6}
                step={.001} resetValue={0} value={focus.offset[axis]}
                onChange={v=>edit({...value,eyes:{...eyes,focus:{...focus,offset:{...focus.offset,[axis]:v}}}})}/>)}
              <ModelNumber label="Near focus" value={value.values.eyeFocus} step={.01} min={0} max={1} resetValue={0}
                onChange={eyeFocus=>edit({...value,values:{...value.values,eyeFocus}})}/>
            </>}
          </>}
        </>}
        {!!morphChoices.length && FACE_MORPH_CHANNELS.map(channel => {
          const target = value.morphs[channel]
          return <label key={channel} className={styles.field}>
            {FACE_LABELS[channel]} target
            <select value={target ? `${target.nodeId}:${target.index}` : ''} onChange={event => mapMorph(channel, event.target.value)}>
              <option value="">Unassigned</option>
              {morphChoices.map(choice => <option key={`${choice.nodeId}:${choice.index}`} value={`${choice.nodeId}:${choice.index}`}>
                {choice.label}
              </option>)}
            </select>
          </label>
        })}
      </div>
    </details>
    {(eyes.leftId || eyes.rightId) && <FaceLookPad face={value} preview={edit} commit={onSave}
      cancel={original=>original===saved ? onClear() : edit(original)}/>}
    <ModelFaceTools nodes={nodes} face={value} edit={edit} />
    {error && <p role="alert" className={rigStyles.faceError}>{error}</p>}
    {(test || saved) && <p role="status" className={styles.muted}>{test ? 'Face preview' : 'Saved face controls'}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={detailButton} disabled={!test || !canSave} onClick={() => { if (test) onSave(test) }}>Save face rig</button>
      {canSave && <button type="button" className={detailButton}
        onClick={() => edit({ ...value, values: neutralFaceValues(value) })}>Neutral</button>}
      {test && <button type="button" className={detailButton} onClick={() => { onClear(); setError('') }}>Cancel face preview</button>}
      {saved && <button type="button" className={detailButton} onClick={() => onSave(null)}>Remove face rig</button>}
    </div>
  </section>
}

/** Map a named role to an explicit imported bone ID. */
function BoneSelect({ label, value, nodes, onChange }: {
  label: string; value?: string; nodes: readonly ModelNodeInfo[]; onChange(id: string | undefined): void
}) {
  return <label className={styles.field}>{label}<select value={value ?? ''} onChange={event => onChange(event.target.value || undefined)}>
    <option value="">Unassigned</option>
    {nodes.map(node => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
  </select></label>
}

/** Edit one local axis and its signed limit in degrees via native controls. */
function RotationInputs({ label, value, max, unavailable, onChange }: {
  label: string; value: FaceRotation; max: number; unavailable?: FaceAxis; onChange(next: FaceRotation): void
}) {
  return <div className={rigStyles.rotationFields}>
    <label className={styles.field}>{label} axis<select value={value.axis}
      onChange={event => onChange({ ...value, axis: event.target.value as FaceAxis })}>
      {axisOptions.map(axis => <option key={axis} value={axis} disabled={axis === unavailable}>{axis.toUpperCase()}</option>)}
    </select></label>
    <ModelNumber label={`${label} limit (°)`} min={-max} max={max} step={1} value={value.degrees}
      onChange={degrees => onChange({ ...value, degrees })} />
  </div>
}
