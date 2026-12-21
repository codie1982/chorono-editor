'use client'

import { FACE_LABELS } from '@/lib/model3d/animation/modelTrackPresentation'
import { boundModelFaceChannels } from '@/lib/model3d/animation/modelCharacterPath'
import { useState } from 'react'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import { FACE_MORPH_CHANNELS, faceChannelRange, hasFaceBinding, neutralFaceValues,
  type FaceAxis, type FaceChannel, type FaceMorphChannel, type FaceRotation, type ModelFaceSettings, type ModelFaceSource } from '@/lib/model3d/face/modelFaceSource'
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
  const canSave = hasFaceBinding(value)
  const mapped = boundModelFaceChannels(value)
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
  if (!bones.length && !morphChoices.length) return <p role="status" className="text-xs">No facial morphs or bones in this model.</p>
  return <section aria-label="Face controls" className={styles.section}>
    <h3>Face Controls</h3>
    {!canSave&&!morphChoices.length&&<p role="status">No facial morphs or mapped jaw/eye bones. Body animation remains available.</p>}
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
    <ModelFaceTools nodes={nodes} face={value} edit={edit} />
    {error && <p role="alert" className={rigStyles.faceError}>{error}</p>}
    {mapped.length ? mapped.map(channel => {
      const number = value.values[channel]
      const [min, max] = faceChannelRange(channel)
      if (channel.startsWith('browRaise.') || channel.startsWith('cheekPuff.'))
        return <ModelNumber key={channel} label={FACE_LABELS[channel]} value={number} min={min} max={max} step={.01}
          resetValue={0} onChange={v=>edit({...value,values:{...value.values,[channel]:v}})}/>
      return <label key={channel} className={rigStyles.morph}>
        <span>{FACE_LABELS[channel]}</span>
        <input type="range" min={min} max={max} step={.01} value={number} aria-valuetext={`${Math.round(number * 100)} percent`}
          onChange={event => edit({ ...value, values: { ...value.values, [channel]: event.target.valueAsNumber } })} />
        <output aria-hidden="true">{Math.round(number * 100)}%</output>
      </label>
    }) : <p className={styles.muted}>Map a bone or morph target to enable a control.</p>}
    {(test || saved) && <p role="status" className={styles.muted}>{test ? 'Face preview' : 'Saved face controls'}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={detailButton} disabled={!test || !canSave} onClick={() => { if (test) onSave(test) }}>Save face rig</button>
      {canSave && <button type="button" className={detailButton}
        onClick={() => edit({ ...value, values: neutralFaceValues() })}>Neutral</button>}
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
