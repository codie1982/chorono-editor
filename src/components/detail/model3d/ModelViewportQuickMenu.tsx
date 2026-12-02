'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { ComponentProps } from 'react'
import { viewportQuickMenuLayout, type ViewportMenuPoint } from './viewportQuickMenuLayout'
import styles from './ModelViewport.module.css'

export interface ViewportQuickAction {
  readonly label: string
  readonly icon: ComponentProps<typeof WelcomeIcon>['name']
  readonly disabled?: boolean
  readonly perform: () => void
}

/** A pane-local command menu shared by mouse and keyboard. Measured screen
 * bounds keep the menu inside its viewport, even in detached and split panes.
 * Dismissal and focus restoration are owned by the opening viewport. */
export function ModelViewportQuickMenu({ actions, size, pointer, onClose }: {
  actions: readonly ViewportQuickAction[]
  size: { width: number; height: number }
  pointer?: ViewportMenuPoint
  onClose(restoreFocus: boolean): void
}) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose)
  close.current = onClose
  const { radial, ...layout } = viewportQuickMenuLayout(size, pointer)
  useLayoutEffect(() => {
    const menu = ref.current
    const target = menu?.querySelector<HTMLElement>('button:not(:disabled)') ?? menu
    target?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const menu = ref.current
    if (!menu) return
    const dismiss = (event: PointerEvent) => {
      if (event.target && !menu.contains(event.target as Node)) close.current(false)
    }
    const owner = menu.ownerDocument
    owner.addEventListener('pointerdown', dismiss, true)
    return () => owner.removeEventListener('pointerdown', dismiss, true)
  }, [])
  return <div ref={ref} role="menu" tabIndex={-1} aria-label="3D quick menu" data-radial={radial} className={styles.quickMenu}
    style={layout} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(true); return }
      if (event.key === 'Tab') { event.preventDefault(); onClose(true); return }
      if (event.key === ' ' && event.repeat) { event.preventDefault(); return }
      const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
        : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0
      if (!step && event.key !== 'Home' && event.key !== 'End') return
      const enabled = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      if (!enabled.length) return
      event.preventDefault(); event.stopPropagation()
      const index = enabled.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1 : (index + step + enabled.length) % enabled.length
      enabled[next].focus({ preventScroll: true })
    }}>
    {radial && <span aria-hidden="true" className={styles.quickCenter}><WelcomeIcon name="viewport" size={22} /></span>}
    {actions.map(({ label, icon, disabled, perform }, i) => {
      const angle = i * Math.PI * 2 / actions.length - Math.PI / 2
      const position = radial ? { left: `${50 + Math.cos(angle) * 28.5}%`, top: `${50 + Math.sin(angle) * 34}%` } : undefined
      return <button type="button" role="menuitem" key={icon} disabled={disabled} tabIndex={-1} style={position}
        onClick={() => { onClose(true); perform() }} className={styles.quickAction}>
        <WelcomeIcon name={icon} size={19} />
        <span>{label}</span>
      </button>
    })}
  </div>
}
