import { useEffect, useRef } from 'react'
import styles from './imageEditor.module.css'

export interface ImageMenuItem {
  label: string
  invoke(): void
  disabled?: boolean
  pressed?: boolean
  shortcut?: string
}

/** A keyboard-accessible disclosure for commands that already belong to the
 * workspace. Escape restores focus before the workspace handles dismissal. */
export function ImageWorkspaceMenu({ label, items, className }: { label: string; items: readonly ImageMenuItem[]; className?: string }) {
  const menu = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  function close(restore = false) {
    if (menu.current) menu.current.open = false
    if (restore) trigger.current?.focus()
  }
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  return <details ref={menu} className={`${styles.commandMenu} ${className ?? ''}`}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}
    onKeyDown={event => {
      if (!event.currentTarget.open) {
        if (event.key !== 'ArrowDown' || event.target !== trigger.current) return
        event.currentTarget.open = true
      }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      if (!buttons.length) return
      const current = buttons.indexOf(event.target as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : event.key === 'ArrowDown' ? (current + 1) % buttons.length : current <= 0 ? buttons.length - 1 : current - 1
      event.preventDefault()
      buttons[next]?.focus()
    }}>
    <summary ref={trigger}>{label}</summary>
    <div className={styles.commandItems} aria-label={label}>
      {items.map(item => <button key={item.label} type="button" disabled={item.disabled} aria-pressed={item.pressed}
        onClick={() => { close(true); item.invoke() }}>
        {item.label}{item.shortcut && <kbd>{item.shortcut}</kbd>}
      </button>)}
    </div>
  </details>
}
