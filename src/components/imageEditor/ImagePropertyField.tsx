import { useEffect, useRef, useState } from 'react'
import styles from './imageEditor.module.css'

interface ImagePropertyFieldProps {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  slider?: boolean
  onCommit(value: number): void
  onPreview?(value?: number): void
}

/** Edits finite document values. A slider drag previews a local value and releases
 * a single history entry. Numeric edits and keyboard changes commit on blur or
 * Enter. Escape and pointer capture loss discard the uncommitted value. */
export function ImagePropertyField({ label, value, min = -1000000, max = 1000000, step = 1, unit,
  slider, onCommit, onPreview }: ImagePropertyFieldProps) {
  const [draft, setDraft] = useState(String(value))
  const latest = useRef(String(value))
  const changed = useRef(false)
  const pointer = useRef<number | null>(null)
  useEffect(() => {
    latest.current = String(value)
    setDraft(latest.current)
    changed.current = false
  }, [value])

  function validate(input: string) {
    const number = Number(input)
    return input.trim() && Number.isFinite(number) && number >= min && number <= max ? number : undefined
  }

  function change(input: string) {
    latest.current = input
    changed.current = true
    setDraft(input)
    onPreview?.(validate(input))
  }

  function cancel() {
    pointer.current = null
    latest.current = String(value)
    changed.current = false
    setDraft(latest.current)
    onPreview?.()
  }

  function commit() {
    if (!changed.current) return
    const next = validate(latest.current)
    cancel()
    if (next !== undefined && next !== value) onCommit(next)
  }

  return <div className={styles.propertyField}>
    <label>{label}{unit && <span className={styles.unit}>{unit}</span>}
      <input aria-label={label} type="number" value={draft} min={min} max={max} step={step}
        onChange={event => change(event.target.value)} onBlur={commit}
        onKeyDown={event => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'Enter') commit()
          else cancel()
        }} />
    </label>
    {slider && <input type="range" aria-label={`${label} slider`} min={min} max={max} step={step}
      value={validate(draft) ?? value} onChange={event => change(event.target.value)} onBlur={commit}
      onPointerDown={event => {
        if (event.button !== 0) return
        pointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerUp={event => {
        if (pointer.current !== event.pointerId) return
        pointer.current = null
        commit()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={() => { if (pointer.current !== null) cancel() }}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Enter') commit()
        else cancel()
      }} />}
  </div>
}
