'use client'

import { useRef, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import styles from './gameWorkspace.module.css'

/** Commit a non-empty name once on Enter or blur, preserving the prior name on Escape. */
export function NameField({ label, value, onChange, disabled }: {
  label: string; value: string; onChange(value: string): void; disabled: boolean
}) {
  const [draft, setDraft] = useState<string>()
  return <label className={styles.field}>
    <span>{label}</span>
    <input className={styles.input} value={draft ?? value} disabled={disabled} maxLength={100}
      onChange={event => setDraft(event.currentTarget.value)}
      onBlur={event => {
        const next = event.currentTarget.value.trim()
        setDraft(undefined)
        if (next && next !== value) onChange(next)
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
        if (event.key === 'Escape') { event.stopPropagation(); setDraft(undefined) }
      }} />
  </label>
}

/** Use the shared numeric editor. A horizontal gesture previews locally and commits once, like typing and range editing. */
export function NumberField({ label, unit, value, onChange, resetValue, min, max, step = 1, disabled }: {
  label: string; unit?: string; value: number; onChange(value: number): void; resetValue?: number
  min?: number; max?: number; step?: number; disabled: boolean
}) {
  const scrub = useRef<{ pointerId: number; initial: number; value: number }>()
  const [draft, setDraft] = useState<number>()
  /** Finish a captured scrub. Ignore canceled or stale results and preserve the editor's committed value. */
  const finish = (pointerId: number, commit: boolean) => {
    const gesture = scrub.current
    if (!gesture || gesture.pointerId !== pointerId) return
    scrub.current = undefined
    setDraft(undefined)
    if (commit && value === gesture.initial && value !== gesture.value) onChange(gesture.value)
  }
  return <div className={styles.field} onPointerDownCapture={event => {
    const target = event.target
    if (disabled || event.button !== 0 || !(target instanceof HTMLInputElement)
      || target.type !== 'text' || !target.classList.contains(styles.numeric) || target.ownerDocument.activeElement === target) return
    scrub.current = { pointerId: event.pointerId, initial: value, value }
  }} onPointerUpCapture={event => finish(event.pointerId, true)} onPointerCancel={event => finish(event.pointerId, false)}
    onLostPointerCapture={event => finish(event.pointerId, false)}>
    <span>{label}{unit && <small> ({unit})</small>}</span>
    <ScrubInput fieldLabel={label} className={styles.numeric} value={draft ?? value} min={min} max={max}
      step={step} resetValue={resetValue} onChange={next => {
        if (!scrub.current) { onChange(next); return }
        scrub.current.value = next
        setDraft(next)
      }} disabled={disabled} />
  </div>
}
