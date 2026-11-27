'use client'

import styles from './ModelTaskWorkspace.module.css'

/** Select the current material and inspect the model parts affected by editing it. */
export function ModelMaterialSlots({ target, slots, active, users, assignment, onSelect, onPickUser }: {
  target?: string; slots: readonly { id: string; name: string; color?: string }[]; active?: string; onSelect(id: string): void
  users?: readonly { id: string; name: string }[]; onPickUser(id: string): void
  assignment?: { name: string; choices: readonly { id: string; name: string }[]; disabled?: boolean
    assign(id: string): void; create(): void; makeUnique(): void }
}) {
  return <section aria-label="Material slots" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No object selected'}</h2><p>Material slots</p></header>
    {slots.length ? <div className={styles.list}>{slots.map(slot => <button key={slot.id} type="button" className={styles.listButton}
      aria-pressed={active === slot.id} onClick={() => onSelect(slot.id)}>
      <span className={styles.swatch} aria-hidden="true" style={{ backgroundColor: slot.color }} />{slot.name}
    </button>)}</div> : <p className={styles.muted}>Select a model part with a material slot.</p>}
    {assignment && <fieldset className={styles.section} disabled={assignment.disabled}>
      <legend className="mb-2 font-medium">Assign to {assignment.name}</legend>
      <label className={styles.field}>Existing material
        <select value="" onChange={event => assignment.assign(event.target.value)}>
          <option value="" disabled>Choose material</option>
          {assignment.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </select>
      </label>
      <button type="button" className={styles.listButton} onClick={assignment.create}>New material</button>
      <button type="button" className={styles.listButton} onClick={assignment.makeUnique}>Make Unique</button>
    </fieldset>}
    {users && users.length > 0 && <details className={styles.section}>
      <summary className="cursor-pointer focus-visible:outline focus-visible:outline-cyan-400">
        {users.length} {users.length === 1 ? 'part uses' : 'parts use'} this material
      </summary>
      <div role="group" aria-label="Material users" className={styles.list}>
        <p className={styles.muted}>Within this model instance</p>
        {users.map(user => <button key={user.id} type="button" className={styles.listButton} onClick={() => onPickUser(user.id)}>{user.name}</button>)}
      </div>
    </details>}
  </section>
}
