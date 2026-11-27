'use client'

import styles from './ModelTaskWorkspace.module.css'

/** Select the current material and inspect the model parts affected by editing it. */
export function ModelMaterialSlots({ target, slots, active, users, onSelect, onPickUser }: {
  target?: string; slots: readonly { id: string; name: string; color?: string }[]; active?: string; onSelect(id: string): void
  users?: readonly { id: string; name: string }[]; onPickUser(id: string): void
}) {
  return <section aria-label="Material slots" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No object selected'}</h2><p>Material slots</p></header>
    {slots.length ? <div className={styles.list}>{slots.map(slot => <button key={slot.id} type="button" className={styles.listButton}
      aria-pressed={active === slot.id} onClick={() => onSelect(slot.id)}>
      <span className={styles.swatch} aria-hidden="true" style={{ backgroundColor: slot.color }} />{slot.name}
    </button>)}</div> : <p className={styles.muted}>Select a model part with a material slot.</p>}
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
