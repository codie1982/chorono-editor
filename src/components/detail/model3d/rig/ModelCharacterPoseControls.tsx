'use client'

import { speechNoteTimes } from '@/lib/editor/detail/speechPoseCommand'
import type { Timeline } from '@/lib/types'
import type { FaceKey } from '@/lib/model3d/face/helpers/source'
import type { ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { boundModelFaceChannels } from '@/lib/model3d/animation/modelCharacterPath'
import { faceLabel } from '@/lib/model3d/animation/modelTrackPresentation'
import { ModelNumber } from '../ModelNumber'
import { useState } from 'react'
import { MAX_CHARACTER_POSES, type SavedModelCharacterPose } from '@/lib/model3d/animation/modelCharacterPose'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

/** Named poses and the current capture share the editor's private source
 * command history. Selection and the unsubmitted name are UI-only. */
export function ModelCharacterPoseControls({ poses, clip, face, onCapture, onSave, onApply, onRemove, onClearJoint, timeline, onSpeech }: {
  poses: readonly SavedModelCharacterPose[]
  clip: boolean
  face?: ModelFaceSettings
  timeline?: Timeline
  onSpeech?(poseId:string,mask:FaceKey[],weight:number,letter:string):void
  onCapture(): void
  onSave(name: string, mask?: FaceKey[]): void
  onApply(pose: SavedModelCharacterPose, mask?: FaceKey[], weight?: number): void
  onRemove(id: string): void
  onClearJoint?(): void
}) {
  const [letter,setLetter] = useState('M')
  const [name, setName] = useState('')
  const [selected, select] = useState('')
  const [mask, setMask] = useState<FaceKey[]>([])
  const [weight, setWeight] = useState(1)
  const roles = boundModelFaceChannels(face)
  const active = mask.filter(role => roles.includes(role))
  const stale = active.length !== mask.length
  const selectedMask = mask.length ? mask : undefined
  const notes = clip && timeline ? speechNoteTimes(timeline,letter) : []
  const pose = poses.find(item => item.id === selected)
  return <section aria-label="Character poses" className={styles.section}>
    <h3>Character poses</h3>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={detailButton} onClick={onCapture}>{clip ? 'Set current pose keys' : 'Apply current pose'}</button>
      {onClearJoint && <button type="button" className={detailButton} onClick={onClearJoint}>Clear joint offset</button>}
    </div>
    <details className={rigStyles.bindings}>
      <summary>Pose library</summary>
      <div className={rigStyles.bindingFields}>
        {(!!roles.length || stale) && <details>
          <summary>Face mask · {stale ? 'Binding changed · reselect' : active.length || 'Whole pose'}</summary>
          <p className={styles.muted}>Select controls to save or apply only these values. Clear all to include joints.</p>
          {roles.map(role => <label className="flex items-center gap-1" key={role}>
            <input type="checkbox" checked={active.includes(role)}
              onChange={e => setMask(e.target.checked ? [...active, role] : active.filter(id => id !== role))}/>
            {faceLabel(face, role)}
          </label>)}
          {selectedMask && <>
            <ModelNumber label="Apply weight" min={0} max={1} step={.01} value={weight} resetValue={1} onChange={setWeight}/>
            <button type="button" className={detailButton} onClick={()=>setMask([])}>Clear mask</button>
          </>}
        </details>}
        <label className={styles.field}>Pose name
          <input maxLength={60} value={name} onChange={event => setName(event.currentTarget.value)} />
        </label>
        <button type="button" className={detailButton} disabled={stale || !name.trim() || poses.length >= MAX_CHARACTER_POSES}
          onClick={() => onSave(name.trim(), selectedMask)}>Save named pose</button>
        {poses.length > 0 && <>
          <label className={styles.field}>Saved pose
            <select value={pose?.id ?? ''} onChange={event => select(event.currentTarget.value)}>
              <option value="">Choose pose</option>
              {poses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {onSpeech && clip && selectedMask && pose && !stale && <details>
            <summary>Speech notes</summary>
            <label className={styles.field}>Match clip notes
              <select value={letter} onChange={e=>setLetter(e.currentTarget.value)}>
                {['M/B/P','A/E','O/Ö/U/Ü','I/ı','İ/i','-'].map(group=>
                  <option key={group} value={group[0]}>{group}</option>)}
              </select>
            </label>
            <p className={styles.muted}>Label notes with a single letter or a dash for rest. Existing keys protect the entire cue.</p>
            <button type="button" className={detailButton} disabled={!notes.length}
              onClick={()=>onSpeech(pose.id,selectedMask,weight,letter)}>Key unedited notes ({notes.length} matches)</button>
          </details>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={detailButton} disabled={!pose || stale}
              onClick={() => { if (pose) onApply(pose, selectedMask, weight) }}>{clip ? 'Key saved pose' : 'Apply saved pose'}</button>
            <button type="button" className={detailButton} disabled={!pose}
              onClick={() => { if (pose) onRemove(pose.id) }}>Remove pose</button>
          </div>
        </>}
      </div>
    </details>
  </section>
}
