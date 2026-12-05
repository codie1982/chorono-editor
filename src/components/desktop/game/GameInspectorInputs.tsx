'use client'

import { useRef, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import styles from './gameWorkspace.module.css'

/** Commit a non-empty name once on Enter or blur, preserving the prior name on Escape. */
export function NameField({ label, value, onChange, disabled, maxLength = 100 }: {
  label: string; value: string; onChange(value: string): void; disabled: boolean; maxLength?: number
}) {
  const [draft, setDraft] = useState<string>()
  return <label className={styles.field}>
    <span>{label}</span>
    <input className={styles.input} value={draft ?? value} disabled={disabled} maxLength={maxLength}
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

/** Use the shared numeric editor. A scrub previews locally and commits once
 * against its starting source. Mixed input can commit the fallback literal
 * and unify all selected roots. */
export function NumberField({ label, unit, value, onChange, sourceRevision, mixed = false, resetValue, min, max, step = 1, integer, disabled }: {
  label: string; unit?: string; value: number; onChange(value: number): boolean | void; resetValue?: number
  min?: number; max?: number; step?: number; integer?: boolean; disabled: boolean; mixed?: boolean
  sourceRevision?: object
}) {
  const scrub = useRef<{ pointerId: number; initial: number; mixed: boolean; sourceRevision?: object; draft?: number }>()
  const [draft, setDraft] = useState<number>()
  const [resetRevision, setResetRevision] = useState(0)
  const preview = scrub.current && scrub.current.sourceRevision === sourceRevision ? draft : undefined
  /** Restore the committed field on command rejection without remounting or moving focus. */
  const submit = (next: number) => {
    if (!disabled && onChange(next) === false) setResetRevision(current => current + 1)
  }
  /** Finish a captured scrub. Ignore canceled or stale results and preserve the editor's committed value. */
  const finish = (pointerId: number, commit: boolean) => {
    const gesture = scrub.current
    if (!gesture || gesture.pointerId !== pointerId) return
    scrub.current = undefined
    setDraft(undefined)
    if (commit && gesture.sourceRevision === sourceRevision && value === gesture.initial && mixed === gesture.mixed
      && gesture.draft !== undefined && (mixed || value !== gesture.draft)) submit(gesture.draft)
  }
  return <div className={styles.field} onPointerDownCapture={event => {
    const target = event.target
    const Input = event.currentTarget.ownerDocument.defaultView?.HTMLInputElement
    if (disabled || event.button !== 0 || !Input || !(target instanceof Input)
      || target.type !== 'text' || !target.classList.contains(styles.numeric) || target.ownerDocument.activeElement === target) return
    scrub.current = { pointerId: event.pointerId, initial: value, mixed, sourceRevision }
  }} onPointerUpCapture={event => finish(event.pointerId, true)} onPointerCancel={event => finish(event.pointerId, false)}
    onLostPointerCapture={event => finish(event.pointerId, false)}
    onKeyDownCapture={event => {
      const gesture = scrub.current
      if (gesture && event.key === 'Escape' && !event.nativeEvent.isComposing) finish(gesture.pointerId, false)
    }}>
    <span>{label}{unit && <small> ({unit})</small>}</span>
    <ScrubInput fieldLabel={label} className={styles.numeric} value={preview ?? value} min={min} max={max}
      resetRevision={resetRevision} sourceRevision={sourceRevision}
      mixed={mixed && preview === undefined} step={step} integer={integer} resetValue={resetValue} onChange={next => {
        const gesture = scrub.current
        if (!gesture) { submit(next); return }
        if (gesture.sourceRevision !== sourceRevision) return
        gesture.draft = next
        setDraft(next)
      }} disabled={disabled} />
  </div>
}
