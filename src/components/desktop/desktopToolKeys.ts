import type { KeyboardEvent } from 'react'

/** Move between visible rail buttons. Portaled popover inputs own their keys. */
export function handleDesktopToolKeys(event: KeyboardEvent<HTMLElement>,
  orientation = event.currentTarget.getAttribute('aria-orientation')): void {
  if (!(event.target instanceof HTMLButtonElement) || !event.currentTarget.contains(event.target)) return
  if (event.target.getAttribute('aria-haspopup') === 'menu') return
  const horizontal = orientation === 'horizontal'
  const previous = horizontal ? 'ArrowLeft' : 'ArrowUp'
  const following = horizontal ? 'ArrowRight' : 'ArrowDown'
  if (![previous, following, 'Home', 'End'].includes(event.key)) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const index = buttons.indexOf(event.target)
  if (index < 0) return
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === previous ? -1 : 1) + buttons.length) % buttons.length
  event.preventDefault()
  event.stopPropagation()
  buttons[next]?.focus()
}
