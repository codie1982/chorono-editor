import { useEffect, useId, useRef, useState } from 'react'
import { IMAGE_BLEND_FAMILIES, IMAGE_BLEND_LABELS } from '@/lib/asset/imageDocument/f1/blend'
import type { ImageDocumentLayer } from '@/lib/asset/imageDocument'
import styles from './imageEditor.module.css'

type Blend = ImageDocumentLayer['blend']

/** Groups implemented kernel IDs by family and lets pointer or keyboard explore
 * a transient result. Selecting an option is the only document commit. */
export function ImageBlendPicker({ blend, onChange, onPreview }: {
  blend: Blend
  onChange(blend: Blend): void
  onPreview(blend?: Blend): void
}) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const id = useId()
  const label = blend === 'source-over' ? 'Normal' : IMAGE_BLEND_LABELS[blend]
  const families = Object.entries(IMAGE_BLEND_FAMILIES).map(([family, modes]) =>
    [family, modes.filter(mode => `${family} ${IMAGE_BLEND_LABELS[mode]}`.toLowerCase().includes(filter.trim().toLowerCase()))] as const)

  function close(restoreFocus: boolean) {
    onPreview()
    setOpen(false)
    setFilter('')
    if (restoreFocus) trigger.current?.focus()
  }

  useEffect(() => { if (open) search.current?.focus() }, [open])

  return <div className={styles.blendPicker} ref={root} onKeyDown={event => {
    if (!open) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      event.preventDefault()
      close(true)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const options = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('button[data-blend-option]') ?? [])
    if (!options.length) return
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    const current = options.indexOf(event.target as HTMLButtonElement)
    const next = current === -1 ? (direction > 0 ? 0 : options.length - 1) : (current + direction + options.length) % options.length
    options[next].focus()
  }} onBlur={event => { if (open && !event.currentTarget.contains(event.relatedTarget)) close(false) }}>
    <button ref={trigger} type="button" aria-label={`Layer blend, ${label}`}
      aria-expanded={open} aria-controls={id} onClick={() => open ? close(false) : setOpen(true)}>
      <span>Karışım</span><strong>{label}</strong>
    </button>
    {open && <div className={styles.blendOptions} id={id} aria-label="Blend modes" onPointerLeave={() => {
      const focused = root.current?.ownerDocument.activeElement as HTMLButtonElement | null
      const mode = focused && root.current?.contains(focused) ? focused.dataset.blendOption as Blend | undefined : undefined
      onPreview(mode)
    }}>
      <input ref={search} aria-label="Search blend modes" placeholder="Search blend modes" value={filter}
        onFocus={() => onPreview()} onChange={event => { setFilter(event.target.value); onPreview() }} />
      {families.every(([, modes]) => !modes.length) && <p role="status" className={styles.note}>No matching blend modes</p>}
      {families.map(([family, modes]) => modes.length > 0 && <fieldset key={family}>
        <legend>{family}</legend>
        {modes.map(mode => <button type="button" key={mode} data-blend-option={mode}
          aria-pressed={mode === blend} onPointerEnter={() => onPreview(mode)} onFocus={() => onPreview(mode)}
          onClick={() => { close(true); onChange(mode) }}>{IMAGE_BLEND_LABELS[mode]}</button>)}
      </fieldset>)}
    </div>}
  </div>
}
