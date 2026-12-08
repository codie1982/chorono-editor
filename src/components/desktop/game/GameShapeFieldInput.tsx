'use client'

import { GAME_SHAPE_2D_KIND_LABELS } from '@/lib/game/componentRegistry'
import styles from './gameWorkspace.module.css'

/** Edit a validated shape kind or opaque RGB color in the Inspector or a variant. */
export function GameShapeFieldInput({ kind, label, value, disabled, onChange }: {
  kind: 'shapeKind' | 'color'
  label: string
  value: string
  disabled: boolean
  onChange(value: string): void
}) {
  return <label className={styles.field}>
    <span>{label}</span>
    {kind === 'shapeKind' ? <select className={styles.input} value={value} disabled={disabled}
      onChange={event => onChange(event.currentTarget.value)}>
      {Object.entries(GAME_SHAPE_2D_KIND_LABELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select> : <input className={styles.input} type="color" value={value} disabled={disabled}
      onChange={event => onChange(event.currentTarget.value)} />}
  </label>
}
