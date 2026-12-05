'use client'

import type { PbrSurface } from '@/lib/model3d/material/pbrSurface'
import styles from './ModelMaterialNodes.module.css'

export type MaterialInlineValues = Pick<PbrSurface, 'color' | 'roughness' | 'metalness' | 'specular'>

/** Display a sampled connection or edit an authored factor. Numeric drafts
 * commit on Enter or blur, and the graph's owning command retains Undo. */
export function MaterialInlineValue({ label, value, source, disabled, onChange }: {
  label: string; value: string | number; source?: string; disabled?: boolean
  onChange(value: string | number): void
}) {
  const display = typeof value === 'number' ? Number(value.toFixed(5)) : value
  if (source) return <span className={styles.inlineLinked} role="status"
    aria-label={`${label}: ${display}, connected to ${source}`} title={`Connected to ${source}`}>
    {display}
  </span>
  if (typeof value === 'string') return <input className={styles.inlineSwatch} type="color" aria-label={label}
    title={value} value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value)} />
  return <input key={display} className={styles.inlineFactor} type="number" aria-label={label}
    min={0} max={1} step="any" defaultValue={display} disabled={disabled}
    onBlur={event => {
      const field = event.currentTarget, next = field.valueAsNumber
      if (field.validity.valid && Number.isFinite(next) && next !== display) onChange(next)
      else field.value = String(display)
    }}
    onKeyDown={event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') event.currentTarget.value = String(display)
      event.currentTarget.blur()
    }} />
}
