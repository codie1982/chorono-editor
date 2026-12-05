'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { ComponentProps } from 'react'
import { viewportQuickMenuLayout, type ViewportMenuPoint } from './viewportQuickMenuLayout'
import styles from './ModelViewport.module.css'

export interface ViewportQuickAction {
  readonly label: string
  readonly icon: ComponentProps<typeof WelcomeIcon>['name']
  readonly disabled?: boolean
  readonly perform?: () => void
  readonly submenu?: (close: () => void) => ReactNode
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
  const submenuRef = useRef<HTMLElement>(null)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const [submenu, setSubmenu] = useState<number>()
  const { radial, ...layout } = viewportQuickMenuLayout(size, pointer)
  const submenuWidth = Math.min(252, Math.max(0, size.width - 8))
  const toRight = layout.left + layout.width + submenuWidth + 12 <= size.width
  const toLeft = layout.left >= submenuWidth + 12
  const submenuLeft = toRight ? layout.width + 8 : toLeft ? -submenuWidth - 8
    : Math.max(4, Math.min(layout.left + (layout.width - submenuWidth) / 2, size.width - submenuWidth - 4)) - layout.left
  const submenuHeight = Math.min(330, Math.max(0, size.height - 8))
  const submenuTop = Math.max(4, Math.min(layout.top, size.height - submenuHeight - 4)) - layout.top
  const returnToRing = () => {
    if (submenu !== undefined) buttons.current[submenu]?.focus({ preventScroll: true })
    setSubmenu(undefined)
  }
  useLayoutEffect(() => {
    if (submenu === undefined) return
    const target = submenuRef.current?.querySelector<HTMLElement>('button:not(:disabled), select:not(:disabled)')
    const focusTarget = target ?? submenuRef.current
    focusTarget?.focus({ preventScroll: true })
  }, [submenu])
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
  return <div ref={ref} role="group" tabIndex={-1} data-radial={radial} className={styles.quickMenu}
    style={layout} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); submenu === undefined ? onClose(true) : returnToRing(); return }
      if (submenu !== undefined && submenuRef.current?.contains(event.target as Node)) return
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
    <div className={styles.quickRing} role="menu" aria-label="3D quick menu" data-radial={radial}>
    {actions.map(({ label, icon, disabled, perform, submenu: content }, i) => {
      const angle = i * Math.PI * 2 / actions.length - Math.PI / 2
      const segment = radial ? ringSegment(angle, actions.length) : undefined
      return <button type="button" role="menuitem" key={icon} disabled={disabled} tabIndex={-1} style={segment?.button}
        ref={node => { buttons.current[i] = node }}
        aria-haspopup={content ? 'dialog' : undefined} aria-expanded={content ? i === submenu : undefined}
        onClick={() => { if (content) setSubmenu(i); else { onClose(true); perform?.() } }} className={styles.quickAction}>
        <span className={styles.quickLabel} style={segment?.label}>
          <WelcomeIcon name={icon} size={19} /><span>{label}</span>
        </span>
      </button>
    })}
    </div>
    {submenu !== undefined && <section ref={submenuRef} role="dialog" tabIndex={-1}
      aria-label={actions[submenu].label} className={styles.quickSubmenu}
      style={{ left: submenuLeft, width: submenuWidth, top: submenuTop, maxHeight: submenuHeight }}>
      <button type="button" className={styles.quickBack} onClick={returnToRing}>← Back</button>
      {actions[submenu].submenu?.(() => onClose(true))}
    </section>}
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
