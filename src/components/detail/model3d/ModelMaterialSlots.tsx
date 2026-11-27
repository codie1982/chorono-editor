'use client'

import styles from './ModelTaskWorkspace.module.css'

/** Select the PBR slot in the adjacent Inspector while keeping object selection independent. */
export function ModelMaterialSlots({ target, slots, active, onSelect }: {
  target?: string; slots: readonly { id: string; name: string; color?: string }[]; active?: string; onSelect(id: string): void
}) {
  return <section aria-label="Material slots" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No object selected'}</h2><p>Material slots</p></header>
    {slots.length ? <div className={styles.list}>{slots.map(slot => <button key={slot.id} type="button" className={styles.listButton}
      aria-pressed={active === slot.id} onClick={() => onSelect(slot.id)}>
      <span className={styles.swatch} aria-hidden="true" style={{ backgroundColor: slot.color }} />{slot.name}
    </button>)}</div> : <p className={styles.muted}>Select a model part with a material slot.</p>}
  </section>
}
