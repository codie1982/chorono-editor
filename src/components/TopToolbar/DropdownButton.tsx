'use client'
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import type { DockEdge } from '@/components/dock/types'
import type { MenuActionItem } from '@/components/ui/ContextMenu'

/** A toolbar action can indicate the current choice and distinguish identically named assets. */
export interface ToolbarMenuItem extends MenuActionItem {
  id?: string
  /** Non-interactive category heading immediately preceding this action. */
  heading?: string
  current?: boolean
  /** Present for persistent visibility toggles. Both states keep the menu open. */
  checked?: boolean
}
export interface ToolbarMenuSection { label: string; items: readonly ToolbarMenuItem[]; collapsible?: boolean }


/** Keyboard traversal follows the live menu. Closed groups retain their
 * commands for expansion but expose only their summary as a focus stop. */
function focusableMenuItems(menu: HTMLDivElement | null): HTMLElement[] {
  return Array.from(menu?.querySelectorAll<HTMLElement>('button:not(:disabled), summary') ?? [])
    .filter(item => item.getClientRects().length > 0)
}

interface PrimaryAction {
  /** A short click or Enter/Space invokes this action; a 400 ms hold opens options. */
  onSelect: () => void
  disabled?: boolean
  title: string
  className: string
}

/** Anchored action menu with native buttons and scoped keyboard navigation.
 * Owns only open/focus state; actions remain synchronous in the original user
 * gesture so native file pickers retain activation. Closing precedes invoking
 * an action; a newly opened dialog can then take focus. Outside dismissal does
 * not steal focus. A primary action enables long-press options without adding
 * a second trigger. Cancel, movement, blur and unmount clear pending holds;
 * releasing after a hold never invokes the primary action. Arrow keys and
 * Shift+F10 provide the same menu without a pointer. The portal flips above
 * low triggers and escapes dock clipping. Listeners exist only while needed.
 */
export default function DropdownButton({ label, sections, status, primaryAction, ariaLabel, appearance, disabled, triggerContent, toolDockEdge, commandIcon }: {
  /** Accessible name for compact symbolic triggers; visible label stays short. */
  ariaLabel?: string
  label: string; sections: readonly ToolbarMenuSection[]; status?: string; primaryAction?: PrimaryAction
  toolDockEdge?: Exclude<DockEdge, 'center'>
  appearance?: 'desktop-menu' | 'desktop-tool'; disabled?: boolean; triggerContent?: ReactNode
  /** Resolve icons only for open menus. No item means a collapsible summary. */
  commandIcon?(section: string, item?: ToolbarMenuItem): ReactNode
}) {
  const [open, setOpen] = useState(false)
  const doc = usePanelOwnerDocument()
  const viewport = doc?.defaultView
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null), initial = useRef<'first' | 'last'>('first')
  const id = useId()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const origin = useRef<{ x: number; y: number } | null>(null), suppressClick = useRef(false)
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight?: number }>({ left: 0, top: 0 })
  /** Cancels only a pending hold; the click suppression survives pointerup. */
  const cancelHold = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; origin.current = null }
  useEffect(() => {
    if (!primaryAction || !doc || !viewport) return
    const cancel = () => { if (origin.current) suppressClick.current = true; cancelHold() }
    viewport.addEventListener('blur', cancel)
    doc.addEventListener('visibilitychange', cancel)
    return () => { cancelHold(); viewport.removeEventListener('blur', cancel); doc.removeEventListener('visibilitychange', cancel) }
  }, [!!primaryAction, doc, viewport])
  useEffect(() => { if (primaryAction?.disabled) { cancelHold(); setOpen(false) } }, [primaryAction?.disabled])
  useLayoutEffect(() => {
    if (!open || !viewport || !trigger.current || !menu.current) return
    const menuElement = menu.current
    const anchor = trigger.current.getBoundingClientRect(), bounds = menuElement.getBoundingClientRect()
    const side = appearance === 'desktop-tool' ? toolDockEdge ?? 'right' : undefined
    const start = side === 'left' ? anchor.right + 6
      : side === 'right' ? anchor.left - bounds.width - 6 : side || appearance === 'desktop-menu' ? anchor.left : anchor.right - bounds.width
    const left = Math.max(8, Math.min(start, viewport.innerWidth - bounds.width - 8))
    const below = anchor.bottom + 4
    const above = Math.min(anchor.top - 4, viewport.innerHeight - 8)
    const roomBelow = Math.max(0, viewport.innerHeight - below - 8)
    const roomAbove = Math.max(0, above - 8)
    // scrollHeight includes items constrained by the previous opening's maxHeight.
    const desiredHeight = menuElement.scrollHeight + bounds.height - menuElement.clientHeight
    const flipDesktopMenu = appearance === 'desktop-menu' && desiredHeight > roomBelow && roomAbove > roomBelow
    const top = flipDesktopMenu ? Math.max(8, above - desiredHeight)
      : side === 'top' || appearance === 'desktop-menu' ? below
      : side === 'bottom' ? Math.max(8, anchor.top - bounds.height - 4)
      : side ? Math.max(8, Math.min(anchor.top, viewport.innerHeight - bounds.height - 8))
      : anchor.bottom + bounds.height + 4 <= viewport.innerHeight - 8 ? anchor.bottom + 4 : Math.max(8, anchor.top - bounds.height - 4)
    const maxHeight = flipDesktopMenu ? above - top : Math.max(0, viewport.innerHeight - top - 8)
    setPosition({ left, top, maxHeight: appearance ? maxHeight : undefined })
  }, [open, appearance, toolDockEdge, viewport])
  useEffect(() => {
    if (!open || !doc || !viewport) return
    const buttons = focusableMenuItems(menu.current)
    buttons?.[initial.current === 'first' ? 0 : buttons.length - 1]?.focus()
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) setOpen(false)
    }
    const dismiss = () => setOpen(false)
    doc.addEventListener('pointerdown', outside, true)
    viewport.addEventListener('resize', dismiss)
    return () => { doc.removeEventListener('pointerdown', outside, true); viewport.removeEventListener('resize', dismiss) }
  }, [open, doc, viewport])
  return <div ref={root} className="relative shrink-0">
    <button ref={trigger} type="button" aria-label={ariaLabel} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      disabled={disabled || primaryAction?.disabled} title={primaryAction?.title ?? (triggerContent ? ariaLabel ?? label : undefined)}
      className={primaryAction?.className ?? (appearance ? `desktop-menu-trigger ${appearance}` : 'h-9 px-3 inline-flex items-center gap-2 whitespace-nowrap rounded bg-gray-700 text-xs font-medium text-gray-100 hover:bg-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400')}
      onPointerDown={event => {
        if (!primaryAction || event.button !== 0) return
        cancelHold(); suppressClick.current = false; origin.current = { x: event.clientX, y: event.clientY }
        event.currentTarget.setPointerCapture(event.pointerId)
        timer.current = setTimeout(() => { timer.current = null; suppressClick.current = true; initial.current = 'first'; setOpen(true) }, 400)
      }}
      onPointerMove={event => {
        if (origin.current && Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 6) { suppressClick.current = true; cancelHold() }
      }}
      onPointerUp={cancelHold}
      onPointerCancel={() => { suppressClick.current = true; cancelHold() }}
      onLostPointerCapture={() => { if (origin.current) suppressClick.current = true; cancelHold() }}
      onBlur={() => { if (origin.current) suppressClick.current = true; cancelHold() }}
      onContextMenu={event => { if (primaryAction) { event.preventDefault(); cancelHold(); suppressClick.current = true; setOpen(true) } }}
      onClick={() => {
        if (suppressClick.current) { suppressClick.current = false; return }
        if (primaryAction) { setOpen(false); primaryAction.onSelect(); return }
        initial.current = 'first'; setOpen(value => !value)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') { suppressClick.current = true; cancelHold(); setOpen(false) }
        if (event.key === 'Enter' || event.key === ' ') suppressClick.current = false
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'F10' && event.shiftKey) {
          event.preventDefault(); event.stopPropagation(); initial.current = event.key === 'ArrowUp' ? 'last' : 'first'; setOpen(true)
        }
      }}>{triggerContent ?? label}{!appearance && !triggerContent && <svg className="inline ml-1" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><path d="m2 4 3 3 3-3" /></svg>}</button>
    {open && doc && createPortal(<div id={id} ref={menu} role="menu" aria-label={`${ariaLabel ?? label} actions`} style={position}
      data-desktop-ui={appearance ? '' : undefined}
      className={`fixed z-[9999] w-72 max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] overflow-y-auto rounded-lg border border-gray-600 bg-gray-900 py-1.5 shadow-2xl ${appearance ? 'desktop-action-menu' : ''}`}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); return }
        if (event.key === 'Tab') { if (appearance) trigger.current?.focus(); setOpen(false); return }
        const buttons = focusableMenuItems(menu.current)
        const index = buttons.indexOf(doc.activeElement as HTMLButtonElement)
        let next: number | undefined
        if (event.key === 'ArrowDown') next = (index + 1) % buttons.length
        if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length
        if (event.key === 'Home') next = 0
        if (event.key === 'End') next = buttons.length - 1
        if (next !== undefined) { event.preventDefault(); buttons[next]?.focus() }
      }}>
      {sections.filter(section => section.items.length).map((section, index) => {
        const className = index ? 'border-t border-gray-700 mt-1 pt-1' : ''
        const items = section.items.map(item => <Fragment key={item.id ?? item.label}>
          {item.heading && <div className="toolbar-menu-section px-3 py-1 text-xs text-gray-400">{item.heading}</div>}
          <button type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.checked} tabIndex={-1} disabled={item.disabled}
           aria-current={item.current || undefined} title={item.disabledReason}
          className="toolbar-menu-item flex w-full min-h-9 items-center gap-2 px-3 py-2 text-left text-xs text-gray-100 hover:bg-blue-700 focus:bg-blue-700 focus:outline-none disabled:text-gray-500 disabled:hover:bg-transparent"
          onClick={event => {
            if (item.checked === undefined) { setOpen(false); trigger.current?.focus() }
            else event.currentTarget.focus()
            item.onSelect()
          }}>
          {(commandIcon || item.icon) && <span aria-hidden="true" className="toolbar-menu-icon">{commandIcon ? commandIcon(section.label, item) : item.icon}</span>}
          <span className="min-w-0 flex-1 break-words">{item.label}</span>
           {item.checked !== undefined && <span aria-hidden="true" className="w-4 text-center font-bold text-sky-200">{item.checked ? '✓' : ''}</span>}
           {(item.current || item.shortcut) && <span aria-hidden="true" className="shrink-0">{[item.current ? '✓' : undefined, item.shortcut].filter(Boolean).join('  ')}</span>}
        </button></Fragment>)
        return section.collapsible ? <details key={section.label} name={id} className={className}>
          <summary role="menuitem" tabIndex={-1} className="toolbar-menu-summary">
            {commandIcon && <span aria-hidden="true" className="toolbar-menu-icon mr-2">{commandIcon(section.label)}</span>}
            <span className="min-w-0 flex-1 break-words">{section.label}</span>
          </summary>
          <div role="group" aria-label={section.label}>{items}</div>
        </details> : <div key={section.label} role="group" aria-label={section.label} className={className}>
          <div className="toolbar-menu-section px-3 py-1 text-[10px] uppercase tracking-wider text-gray-400">{section.label}</div>
          {items}
        </div>
      })}
      {status && <p className="mx-3 mt-2 border-t border-gray-700 pt-2 pb-1 text-[11px] leading-relaxed text-gray-400 whitespace-pre-line break-words" role="status">{status}</p>}
    </div>, doc.body)}
  </div>
}
