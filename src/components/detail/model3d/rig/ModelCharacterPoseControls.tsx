'use client'

import { useState } from 'react'
import { MAX_CHARACTER_POSES, type SavedModelCharacterPose } from '@/lib/model3d/animation/modelCharacterPose'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

/** Named poses and the current capture share the editor's private source
 * command history. Selection and the unsubmitted name are UI-only. */
export function ModelCharacterPoseControls({ poses, clip, onCapture, onSave, onApply, onRemove, onClearJoint }: {
  poses: readonly SavedModelCharacterPose[]
  clip: boolean
  onCapture(): void
  onSave(name: string): void
  onApply(pose: SavedModelCharacterPose): void
  onRemove(id: string): void
  onClearJoint?(): void
}) {
  const [name, setName] = useState('')
  const [selected, select] = useState('')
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
        <label className={styles.field}>Pose name
          <input maxLength={60} value={name} onChange={event => setName(event.currentTarget.value)} />
        </label>
        <button type="button" className={detailButton} disabled={!name.trim() || poses.length >= MAX_CHARACTER_POSES}
          onClick={() => onSave(name.trim())}>Save named pose</button>
        {poses.length > 0 && <>
          <label className={styles.field}>Saved pose
            <select value={pose?.id ?? ''} onChange={event => select(event.currentTarget.value)}>
              <option value="">Choose pose</option>
              {poses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={detailButton} disabled={!pose}
              onClick={() => { if (pose) onApply(pose) }}>{clip ? 'Key saved pose' : 'Apply saved pose'}</button>
            <button type="button" className={detailButton} disabled={!pose}
              onClick={() => { if (pose) onRemove(pose.id) }}>Remove pose</button>
          </div>
        </>}
      </div>
    </details>
  </section>
}
