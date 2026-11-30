'use client'

import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import styles from './ModelParticleAction.module.css'

type ActionIcon = ComponentProps<typeof WelcomeIcon>['name']
type TooltipPosition = { left: number; top: number; above: boolean; document: Document }

/** Anchor help to a control in its own window, outside transformed or clipped graph/dock surfaces. */
export function ParticleHint({ text, className, children }: {
  text: string
  className?: string
  children(descriptionId: string): ReactNode
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const id = useId()
  const [position, setPosition] = useState<TooltipPosition>()
  const interaction = useRef({ hovered: false, focused: false })

  /** Keep each tooltip within its owning window, even when its button sits in a narrow dock. */
  const show = () => {
    const anchor = ref.current
    const viewport = anchor?.ownerDocument.defaultView
    if (!anchor || !viewport) return
    const bounds = anchor.getBoundingClientRect()
    const width = Math.min(270, viewport.innerWidth - 16)
    const above = bounds.bottom > viewport.innerHeight - 102 && bounds.top > 102
    setPosition({
      left: Math.max(8, Math.min(bounds.left, viewport.innerWidth - width - 8)),
      top: above ? bounds.top - 6 : bounds.bottom + 6,
      above,
      document: anchor.ownerDocument,
    })
  }
  useEffect(() => {
    const viewport = position?.document.defaultView
    if (!viewport) return
    const hide = () => setPosition(undefined)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const target = event.target as HTMLElement | null
      if (!target?.closest?.('[data-particle-wiring="true"], [role="menu"]')) event.preventDefault()
      hide()
    }
    viewport.addEventListener('keydown', onKey, true)
    viewport.addEventListener('scroll', hide, true)
    viewport.addEventListener('resize', hide)
    return () => {
      viewport.removeEventListener('keydown', onKey, true)
      viewport.removeEventListener('scroll', hide, true)
      viewport.removeEventListener('resize', hide)
    }
  }, [position])

  return <span className={className ?? styles.anchor} ref={ref}
    onPointerEnter={event => {
      if (event.pointerType !== 'touch' && !event.buttons) { interaction.current.hovered = true; show() }
    }}
    onPointerLeave={() => {
      interaction.current.hovered = false
      if (!interaction.current.focused) setPosition(undefined)
    }}
    onFocus={event => {
      if (event.target.matches(':focus-visible')) { interaction.current.focused = true; show() }
    }}
    onBlur={() => {
      interaction.current.focused = false
      if (!interaction.current.hovered) setPosition(undefined)
    }}
    onPointerDown={() => setPosition(undefined)}>
    {children(id)}
    {position ? createPortal(<span id={id} role="tooltip" className={styles.tooltip}
      style={{ top: position.top, left: position.left, transform: position.above ? 'translateY(-100%)' : undefined }}>
      {text}
    </span>, position.document.body) : <span id={id} hidden>{text}</span>}
  </span>
}

/** Standard simulator control with a visible text label, a line icon and accessible supplemental action help. */
export function ModelParticleAction({ icon, label, hint, iconOnly, className, fullWidth, ...button }: {
  icon: ActionIcon
  label: string
  hint: string
  iconOnly?: boolean
  fullWidth?: boolean
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return <ParticleHint text={hint} className={fullWidth ? styles.full : undefined}>{descriptionId =>
    <button type="button" {...button} className={`${styles.action} ${className ?? ''}`}
      aria-label={iconOnly ? label : undefined} aria-describedby={descriptionId}>
      <WelcomeIcon name={icon} size={16} />
      {!iconOnly && <span>{label}</span>}
    </button>}
  </ParticleHint>
}
