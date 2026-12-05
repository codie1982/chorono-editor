'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { ComponentProps } from 'react'
import { viewportQuickMenuLayout, viewportQuickMenuSector, type ViewportMenuPoint } from './viewportQuickMenuLayout'
import styles from './ModelViewport.module.css'

export interface ViewportQuickAction {
  readonly label: string
  readonly icon: ComponentProps<typeof WelcomeIcon>['name']
  readonly disabled?: boolean
  readonly perform?: () => void
  readonly submenu?: ReactNode | ((close: () => void) => ReactNode)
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
  const [active, setActive] = useState<string>()
  const submenu = actions.find(action => action.label === active)
  const { radial, ...layout } = viewportQuickMenuLayout(size, pointer)
  const last = useRef<string>()
  useLayoutEffect(() => {
    const menu = ref.current
    const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    const target = active ? items[1] ?? items[0] : items.find(item => item.dataset.quickAction === last.current) ?? items[0]
    ;(target ?? menu)?.focus({ preventScroll: true })
  }, [active])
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
  return <div ref={ref} role={submenu ? "dialog" : "menu"} tabIndex={-1} aria-label={submenu?.label ?? "3D quick menu"} data-radial={radial && !submenu} data-submenu={!!submenu} className={styles.quickMenu}
    style={layout} onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation()
        if (submenu) setActive(undefined)
        else onClose(true)
        return
      }
      if (submenu) return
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
    {submenu ? <>
      <div className={styles.quickSubmenuHeader}><button type="button" onClick={() => setActive(undefined)}>‹ Back</button>
        <strong>{submenu.label}</strong></div>
      {typeof submenu.submenu === 'function' ? submenu.submenu(() => onClose(true)) : submenu.submenu}
    </> : <>
      {radial && <span aria-hidden="true" className={styles.quickCenter}><WelcomeIcon name="viewport" size={22} /></span>}
      {actions.map(({ label, icon, disabled, perform, submenu }, i) => {
        const sector = radial ? viewportQuickMenuSector(i, actions.length) : undefined
        return <button type="button" role="menuitem" key={label} aria-label={label} aria-haspopup={submenu ? "dialog" : undefined}
          data-quick-action={label} disabled={disabled} tabIndex={-1} style={sector?.button} className={styles.quickAction}
          onClick={() => {
            if (submenu) { last.current = label; setActive(label); return }
            onClose(true); perform?.()
          }}>
          <span className={styles.quickActionLabel} style={sector?.label}><WelcomeIcon name={icon} size={17} />{label}</span>
        </button>
      })}
    </>}
  </div>
}

/** Clip the button and its pointer target to an annular sector in CSS
 * percentages. Equal angles preserve command positions as the viewport scales. */
function ringSegment(angle: number, count: number) {
  const half = Math.PI / count - .018
  const point = (theta: number, radius: number) => ({ x: 50 + Math.cos(theta) * radius, y: 50 + Math.sin(theta) * radius })
  const arc = (radius: number, direction: number) =>
    Array.from({ length: 13 }, (_, index) => point(angle + direction * half * (index / 6 - 1), radius))
  const vertices = [...arc(49.8, 1), ...arc(22, -1)]
  const left = Math.min(...vertices.map(vertex => vertex.x)), top = Math.min(...vertices.map(vertex => vertex.y))
  const width = Math.max(...vertices.map(vertex => vertex.x)) - left, height = Math.max(...vertices.map(vertex => vertex.y)) - top
  const relative = (x: number, y: number) => ({ x: `${(x - left) / width * 100}%`, y: `${(y - top) / height * 100}%` })
  const clip = vertices.map(({ x, y }) => { const local = relative(x, y); return `${local.x} ${local.y}` }).join(',')
  const center = point(angle, 35)
  const label = relative(center.x, center.y)
  return {
    button: { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, clipPath: `polygon(${clip})` },
    label: { left: label.x, top: label.y },
  }
}
