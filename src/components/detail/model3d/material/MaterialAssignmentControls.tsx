'use client'

import { useEffect, useRef } from 'react'
import { modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import type { ModelMaterialUser } from '@/lib/model3d/material/modelMaterialAssignment'
import styles from '../ModelTaskWorkspace.module.css'
import type { useMaterialWorkspaceAssignment } from './useMaterialWorkspaceAssignment'

export interface MaterialReplacement {
  name: string
  choices: readonly { id: string; name: string }[]
  disabled?: boolean
  replace(id: string): void
  makeUnique(): void
}

/** Surface explicit model assignments and their scene actions independently
 * of the graph's node controls. Selection and isolation remain transient. */
export function MaterialAssignmentControls({ editor, replacement, blocked, onSelect, onIsolate, onFrozen, isIsolated, focusChooser, onFocusChooser }: {
  editor: ReturnType<typeof useMaterialWorkspaceAssignment>; replacement?: MaterialReplacement; blocked: boolean
  onSelect(user: ModelMaterialUser): void; onIsolate(user: ModelMaterialUser): void
  onFrozen(user: ModelMaterialUser, frozen: boolean): void; isIsolated(user: ModelMaterialUser): boolean
  focusChooser?: boolean
  onFocusChooser?(): void
}) {
  const chooser = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    if (focusChooser && !blocked && chooser.current) {
      chooser.current.focus({ preventScroll: true })
      onFocusChooser?.()
    }
  }, [focusChooser, blocked, onFocusChooser])
  return <section aria-label="Material assignment" className={styles.panel}>
    <fieldset className={styles.section} disabled={blocked}>
      <label className={styles.field}>Open Material
        <select ref={chooser} value={editor.openedKey} onChange={event => editor.open(event.target.value)}>
          <option value="">Selected material slot</option>
          {editor.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </select>
      </label>
      <div className={styles.materialRowActions}>
        <button type="button" className={styles.listButton} onClick={editor.create}>New Material</button>
        <button type="button" className={styles.primary} onClick={editor.assign} disabled={!!editor.reason} title={editor.reason}>Assign Material</button>
      </div>
      <p className={styles.muted} role="status">{editor.reason ?? `${editor.count} selected material ${editor.count === 1 ? 'slot' : 'slots'}${editor.copies ? ' · Copies across model sources' : ''}`}</p>
    </fieldset>
    {replacement && <fieldset className={styles.section} disabled={blocked || replacement.disabled}>
      <label className={styles.field}>Replace Material…
        <select value="" title={`Replace material in ${replacement.name}`} onChange={event => replacement.replace(event.target.value)}>
          <option value="" disabled>Choose material</option>
          {replacement.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </select>
      </label>
      <button type="button" className={styles.listButton} onClick={replacement.makeUnique}>Make Unique</button>
    </fieldset>}
    {editor.material && <details className={styles.section}>
      <summary className={styles.materialUsersSummary}>Used By ({editor.users.length})</summary>
      {editor.users.length ? <ul className={styles.list}>
        {editor.users.map(user => <li key={modelSelectionKey(user.selection)} className={styles.materialUser}>
          <strong>{user.name}</strong>
          <span className={styles.muted}>{user.slots.join(', ')}{user.copy ? ' · Material copy' : ''}</span>
          <div className={styles.materialRowActions}>
            <button type="button" className={styles.listButton} aria-label={`Select ${user.name}`} disabled={blocked} onClick={() => onSelect(user)}>Select</button>
            <button type="button" className={styles.listButton} aria-label={`Isolate ${user.name}`} aria-pressed={isIsolated(user)} disabled={blocked} onClick={() => onIsolate(user)}>Isolate</button>
            <button type="button" className={styles.listButton} aria-label={`${user.frozen ? 'Unfreeze' : 'Freeze'} ${user.name}`}
              disabled={blocked || user.instanceFrozen} title={user.instanceFrozen ? 'Unfreeze the model instance in Scene Explorer.' : undefined}
              onClick={() => onFrozen(user, !user.frozen)}>{user.frozen ? 'Unfreeze' : 'Freeze'}</button>
          </div>
        </li>)}
      </ul> : <p className={styles.muted}>This material has no assigned models.</p>}
    </details>}
  </section>
}
