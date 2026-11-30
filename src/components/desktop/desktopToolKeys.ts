import type { KeyboardEvent } from 'react'

/** Move between visible rail buttons. Portaled popover inputs own their keys. */
export function handleDesktopToolKeys(event: KeyboardEvent<HTMLElement>): void {
  if (!(event.target instanceof HTMLButtonElement) || !event.currentTarget.contains(event.target)) return
  if (event.target.getAttribute('aria-haspopup') === 'menu') return
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const index = buttons.indexOf(event.target)
  if (index < 0) return
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
  event.preventDefault()
  event.stopPropagation()
  buttons[next]?.focus()
}
