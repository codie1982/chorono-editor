'use client'

import { useState } from 'react'
import type { ModelNodeInfo, ModelVector } from '@/lib/model3d/content/types'
import type { ModelRigPreview } from '@/lib/model3d/rig/modelRigPreview'
import type { ModelIkSettings } from '@/lib/model3d/rig/modelRigSource'
import type { Model3DData } from '@/lib/model3d/types'
import { ModelNumber } from '../ModelNumber'
import { ModelExposedParameters } from '../ModelExposedParameters'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

export type RigTool = 'motion' | 'face' | 'ik'
const toolOptions = [ ['motion', 'Motion Rig'], ['face', 'Face Rig'], ['ik', 'IK'] ] as const
const axes = ['x', 'y', 'z'] as const
const zero = { x: 0, y: 0, z: 0 }
type PreviewEdit = (change: (current: ModelRigPreview) => ModelRigPreview) => void

/** Show the current Animation task's controls. Pose changes stay in the test
 * viewport. Skeleton wiring edits use the shared source command and Undo. */
export function ModelRigTools({ task, tool, onTool, data, instanceId, nodes, joint, preview, onPreview, onReset, eligibleTargets, onChange, onSaveIk, disabled }: {
  task: 'skeleton' | 'pose'; tool: RigTool; onTool(next: RigTool): void; data: Model3DData; instanceId: string; nodes: readonly ModelNodeInfo[]
  joint?: ModelNodeInfo; preview?: ModelRigPreview; onPreview: PreviewEdit; onReset(): void
  eligibleTargets: ReadonlySet<string>; onChange(next: Model3DData): void; onSaveIk(next: ModelIkSettings | null): void; disabled: boolean
}) {
  if (task === 'skeleton') return <fieldset disabled={disabled} className={rigStyles.tools}>
    <div className={styles.section}>
      <h3>Wire Parameters</h3>
      {joint ? <ModelExposedParameters data={data} targetPrefix={`model3d.content.instances.${instanceId}.nodes.${joint.id}.`}
        eligibleTargets={eligibleTargets} wireNodes={nodes} onChange={onChange} />
        : <p className={styles.muted}>Select a bone to expose its channels.</p>}
    </div>
  </fieldset>
  const canReset = !!preview && (Object.keys(preview.rotations).length > 0 || Object.keys(preview.morphWeights).length > 0 || !!preview.ik)
  return <section aria-label="Rig tools" className={rigStyles.tools}>
    <div role="group" aria-label="Rig tool" className={rigStyles.modes}>
      {toolOptions.map(([id, label]) => <button key={id} type="button" aria-pressed={id === tool} onClick={() => onTool(id)}>{label}</button>)}
    </div>
    <div className={rigStyles.previewBar}><span>Test pose</span>
      <button type="button" className={detailButton} disabled={!canReset} onClick={onReset}>Reset test pose</button>
    </div>
    <fieldset disabled={disabled} className="grid min-w-0 gap-3">
      {tool === 'motion' && <MotionRig joint={joint} preview={preview} onPreview={onPreview} />}
      {tool === 'face' && <FaceRig nodes={nodes} preview={preview} onPreview={onPreview} />}
      {tool === 'ik' && <IkRig nodes={nodes} joint={joint} preview={preview} onPreview={onPreview}
        saved={data.content?.instances[instanceId]?.rig?.ik} onSave={onSaveIk} />}
    </fieldset>
  </section>
}

/** Preview relative local rotation on the selected imported joint. */
function MotionRig({ joint, preview, onPreview }: { joint?: ModelNodeInfo; preview?: ModelRigPreview; onPreview: PreviewEdit }) {
  if (!joint) return <p className={styles.muted}>Select a bone in Skeleton to test its rotation.</p>
  const rotation = preview?.rotations[joint.id] ?? zero
  return <div className={styles.section}><h3>FK Rotation</h3>
    {axes.map(axis => <ModelNumber key={axis} label={`FK ${axis.toUpperCase()} (°)`} min={-360} max={360} step={1}
      value={rotation[axis]} onChange={value => onPreview(current => ({ ...current,
        rotations: { ...current.rotations, [joint.id]: { ...(current.rotations[joint.id] ?? zero), [axis]: value } },
      }))} />)}
    <p className={styles.muted}>Local rotation offsets on the sampled pose.</p>
  </div>
}

/** Preview weights for one imported morph mesh. Sliders borrow source names and indices. */
function FaceRig({ nodes, preview, onPreview }: { nodes: readonly ModelNodeInfo[]; preview?: ModelRigPreview; onPreview: PreviewEdit }) {
  const [meshId, setMeshId] = useState('')
  const meshes = nodes.filter(node => node.morphTargets?.length)
  const mesh = meshes.find(node => node.id === meshId) ?? meshes[0]
  if (!mesh) return <p className={styles.muted}>Import a model with morph targets to test facial expressions.</p>
  return <div className={styles.section}><h3>Blend Shapes</h3>
    <label className={styles.field}>Face mesh<select value={mesh.id} onChange={event => setMeshId(event.target.value)}>
      {meshes.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
    </select></label>
    {mesh.morphTargets?.map(morph => {
      const weight = preview?.morphWeights[mesh.id]?.[morph.index] ?? morph.weight
      return <label key={morph.index} className={rigStyles.morph}>
        <span>{morph.name}</span><input aria-label={`${morph.name} weight`} aria-valuetext={`${Math.round(weight * 100)} percent`}
          type="range" min={0} max={1} step={.01} value={weight} onChange={event => {
            const value = event.target.valueAsNumber
            onPreview(current => ({ ...current, morphWeights: {
              ...current.morphWeights, [mesh.id]: { ...current.morphWeights[mesh.id], [morph.index]: value },
            } }))
          }} /><output aria-hidden="true">{Math.round(weight * 100)}%</output>
      </label>
    })}
  </div>
}

/** Edit a temporary test. An explicit action saves the two-link setting to the
 * instance draft; turning off the preview reveals the saved pose. */
function IkRig({ nodes, joint, preview, onPreview, saved, onSave }: {
  nodes: readonly ModelNodeInfo[]; joint?: ModelNodeInfo; preview?: ModelRigPreview; onPreview: PreviewEdit
  saved?: ModelIkSettings; onSave(next: ModelIkSettings | null): void
}) {
  const parent = nodes.find(item => item.id === joint?.parentId && item.kind === 'Bone')
  if (!joint || !parent) return <p className={styles.muted}>Select a tip bone with a bone parent to test an IK chain.</p>
  const supportsTwo = nodes.some(item => item.id === parent.parentId && item.kind === 'Bone')
  const test = preview?.ik?.tipId === joint.id ? preview?.ik : undefined
  const initial: ModelIkSettings = { tipId: joint.id, chainLength: supportsTwo ? 2 : 1, influence: 1,
    targetOffset: { x: .2, y: -.12, z: 0 }, poleOffset: { x: 0, y: 0, z: .45 } }
  const ik = test ?? (saved?.tipId === joint.id ? saved : initial)
  /** Commit an update only to the editor's test constraint. */
  const patch = (values: Partial<ModelIkSettings>) => onPreview(current => ({ ...current,
    ik: { ...(current.ik?.tipId === joint.id ? current.ik : ik), ...values },
  }))
  return <div className={styles.section}><h3>IK Constraint</h3>
    <label className="flex items-center gap-2"><input type="checkbox" checked={!!test} onChange={event => {
      const enabled = event.target.checked
      onPreview(current => ({ ...current, ik: enabled ? ik : undefined }))
    }} />Preview IK</label>
    <label className={styles.field}>Chain length<select value={ik.chainLength} disabled={!test}
      onChange={event => patch({ chainLength: event.target.value === '2' ? 2 : 1 })}>
      <option value="1">1 bone</option>{supportsTwo && <option value="2">2 bones</option>}
    </select></label>
    <ModelNumber label="IK influence (%)" value={ik.influence * 100} min={0} max={100} step={1} disabled={!test}
      onChange={value => patch({ influence: value / 100 })} />
    <div className={rigStyles.vectors}><h4>Target Offset</h4>
      {axes.map(axis => <ModelNumber key={axis} label={`Target ${axis.toUpperCase()}`} value={ik.targetOffset[axis]} min={-10} max={10} step={.01} disabled={!test}
        onChange={value => patch({ targetOffset: { ...ik.targetOffset, [axis]: value } })} />)}
    </div>
    {ik.chainLength === 2 && <div className={rigStyles.vectors}><h4>Pole Offset</h4>
      {axes.map(axis => <ModelNumber key={axis} label={`Pole ${axis.toUpperCase()}`} value={ik.poleOffset[axis]} min={-10} max={10} step={.01} disabled={!test}
        onChange={value => patch({ poleOffset: { ...ik.poleOffset, [axis]: value } })} />)}
    </div>}
    <p className={styles.muted}>Offsets use normalized rig units. Target starts at the tip, pole at the chain root.</p>
    {saved && <p role="status">Saved IK · {nodes.find(node => node.id === saved.tipId)?.name ?? saved.tipId}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={detailButton} disabled={test?.chainLength !== 2}
        onClick={() => { if (test) onSave(test) }}>{saved && saved.tipId !== joint.id ? 'Replace saved IK' : 'Save IK'}</button>
      {saved && <button type="button" className={detailButton} onClick={() => onSave(null)}>Remove saved IK</button>}
    </div>
    {test?.chainLength === 1 && <p className={styles.muted}>Choose a two-bone chain to save IK.</p>}
  </div>
}
