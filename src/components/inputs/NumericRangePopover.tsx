'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  anchor: HTMLInputElement
  label: string
  value: number
  min: number
  max: number
  step: number
  onCommit(value: number): void
  onClose(): void
}

/** A field-width range control rendered above dock clipping in its owning window.
 * A modal's controls stay inside its top layer so the slider can take focus.
 * Pointer movement updates the displayed draft and releases one committed value.
 * The native range commits keyboard adjustments directly. Escape, lost capture,
 * scrolling, and unmount discard an unfinished drag and clean up the timer. */
export function NumericRangePopover({ anchor, label, value, min, max, step, onCommit, onClose }: Props) {
  const rect = anchor.getBoundingClientRect()
  const window = anchor.ownerDocument.defaultView!
  const below = window.innerHeight - rect.bottom >= 54 || rect.top < 54
  const [draft, setDraft] = useState<number>()
  const slider = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const startValue = useRef<number>()
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const close = () => closeRef.current()
    slider.current?.focus({ preventScroll: true })
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [window])

  /** Return focus when the slider still owns it, without stealing focus after Tab. */
  const dismiss = () => {
    if (anchor.ownerDocument.activeElement === slider.current && anchor.isConnected) anchor.focus({ preventScroll: true })
    onClose()
  }

  return createPortal(
    <div role="dialog" aria-label={label + ' range'} style={{ left: rect.left, width: rect.width, ...(below ? { top: rect.bottom + 3 } : { bottom: window.innerHeight - rect.top + 3 }) }}
      className="fixed z-[100] grid gap-0.5 rounded border border-gray-600 bg-gray-900 px-2 py-1 text-xs text-gray-100 shadow-lg">
      <output className="justify-self-end tabular-nums">{Number((draft ?? value).toPrecision(12))}</output>
      <input ref={slider} type="range" aria-label={label + ' slider'} className="h-4 w-full cursor-ew-resize accent-sky-400"
        min={min} max={max} step={step > 0 ? step : 'any'} value={draft ?? value}
        onBlur={onClose}
        onPointerDown={() => { clearTimeout(timer.current); startValue.current = value }}
        onPointerUp={event => {
          const initial = startValue.current
          startValue.current = undefined
          setDraft(undefined)
          if (initial === value) onCommit(event.currentTarget.valueAsNumber)
          timer.current = setTimeout(dismiss, 1500)
        }}
        onPointerCancel={dismiss}
        onLostPointerCapture={() => { if (startValue.current !== undefined) dismiss() }}
        onChange={event => {
          const next = event.currentTarget.valueAsNumber
          if (startValue.current === undefined) onCommit(next)
          else setDraft(next)
        }}
        onKeyDown={event => {
          event.stopPropagation()
          if (event.key === 'Escape' || event.key === 'Enter') {
            event.preventDefault()
            dismiss()
          }
        }} />
    </div>,
    anchor.closest('dialog[open]') ?? anchor.ownerDocument.body,
  )
}
