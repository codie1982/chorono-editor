'use client'

import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Hint = { document: Document; x: number; y: number; above: boolean }

/** Icon-only editing action with a native accessible name. Its hover and
 * keyboard hints render in the owning window, clear of clipped dock panels. */
export function EditIconButton({ label, hint, icon, className = '', onKeyDown, ...props }: {
  label: string
  hint?: string
  icon: ReactNode
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'title'>) {
  const [anchor, setAnchor] = useState<Hint>()
  const show = (element: HTMLElement) => {
    const document = element.ownerDocument
    const rect = element.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const above = rect.bottom + 64 > document.documentElement.clientHeight
    setAnchor({ document, x: Math.min(Math.max(8, rect.left), Math.max(8, width - 196)), y: above ? rect.top - 6 : rect.bottom + 6, above })
  }
  return <span className="inline-flex min-w-0"
    onPointerEnter={event => { if (!event.buttons && event.pointerType !== 'touch') show(event.currentTarget) }}
    onPointerLeave={event => { if (!event.currentTarget.querySelector(':focus-visible')) setAnchor(undefined) }}>
    <button type="button" {...props} aria-label={label} aria-description={hint}
      className={`inline-grid min-h-8 min-w-8 place-items-center rounded border border-gray-600 bg-gray-800 px-1.5 text-gray-200 hover:border-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 disabled:pointer-events-none disabled:opacity-40 aria-pressed:border-orange-400 aria-pressed:bg-orange-950 ${className}`}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) show(event.currentTarget) }}
      onBlur={() => setAnchor(undefined)} onPointerDown={() => setAnchor(undefined)}
      onKeyDown={event => {
        if (event.key === 'Escape') setAnchor(undefined)
        onKeyDown?.(event)
      }}>
      {icon}
    </button>
    {anchor && createPortal(<span role="tooltip" aria-hidden="true"
      className="pointer-events-none fixed z-[10000] w-max max-w-48 rounded border border-slate-600 bg-slate-950 px-2 py-1 text-xs text-slate-100 shadow-lg"
      style={{ left: anchor.x, top: anchor.y, transform: anchor.above ? 'translateY(-100%)' : undefined }}>
      {hint ? <><strong className="block">{label}</strong>{hint}</> : label}
    </span>, anchor.document.body)}
  </span>
}
