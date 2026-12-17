'use client'
import {
  useEffect, useId, useRef, useState, useCallback, type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { usePanelOwnerDocument } from './panelOwnerDocument'
import { contextCommandIcon } from '../desktop/menus/DesktopMenuIcons'
import { placeContextMenu } from './ContextMenuPlacement'

// ── Menu item types ─────────────────────────────────────────────────────────
//
// A flat declarative model that mirrors what most editors expose right-click:
//
//   • action     — a clickable row that fires an onSelect callback
//   • separator  — a thin divider line, no interaction
//   • submenu    — opens a nested menu when hovered / activated
//
// All items can be `disabled` (greyed-out, non-clickable) so we can show the
// shape of available commands even when context doesn't permit them.

export interface MenuActionItem {
  kind:      'action'
  label:     string
  shortcut?: string                  // e.g. '⌘D' — shown right-aligned
  disabled?: boolean
  /** Explain a capability/ownership restriction without widening the menu label. */
  disabledReason?: string
  /** Optional screen-reader description for an enabled command. */
  description?: string
  /** Optional small leading icon — anything renderable. */
  icon?:     ReactNode
  onSelect:  () => void
}

export interface MenuSeparatorItem { kind: 'separator'; heading?: string }

export interface MenuSubmenuItem {
  kind:      'submenu'
  label:     string
  disabled?: boolean
  icon?: ReactNode
  items:     MenuItem[]
}

export type MenuItem = MenuActionItem | MenuSeparatorItem | MenuSubmenuItem

// ── Public component ────────────────────────────────────────────────────────

interface ContextMenuProps {
  /** Viewport coords from the pointer event. */
  x: number
  y: number
  items: MenuItem[]
  onClose: () => void
  label?: string
  /** Focus the first enabled action when invoked from the keyboard. */
  autoFocus?: boolean
  /** Opt into a native dialog host so the menu stays in its active top layer. */
  portalTarget?: HTMLElement | null
}

/**
 * Floating, multi-level context menu. Portalled into document.body so it
 * escapes any ancestor `transform` (which would otherwise make
 * `position:fixed` behave like `position:absolute` — the SceneCanvas pan
 * wrapper hits exactly this trap).
 *
 *   • Esc closes
 *   • Click outside closes
 *   • Action selection → onSelect() then onClose()
 *   • Submenus open on hover (with a short close-delay so the user can
 *     reach the submenu without it closing on transit) and on click
 */
export default function ContextMenu({ x, y, items, onClose, label, autoFocus, portalTarget }: ContextMenuProps) {
  const doc = usePanelOwnerDocument()
  const menuId = useId()
  if (!doc) return null
  return createPortal(
    <MenuLayer x={x} y={y} items={items} onClose={onClose} label={label} autoFocus={autoFocus} menuId={menuId} root />,
    portalTarget ?? doc.body,
  )
}

// ── Internal layer (recursive for submenus) ─────────────────────────────────

interface LayerProps {
  x: number
  y: number
  /** Parent row's viewport left edge, used to open constrained submenus left. */
  parentLeft?: number
  items: MenuItem[]
  onClose: () => void
  autoFocus?: boolean
  menuId: string
  /** True only for the outermost menu — drives the global click/escape listeners. */
  root?: boolean
  label?: string
  /** Provided by a parent MenuLayer to its child submenu. The child invokes
   *  it whenever its pointer/focus state changes (self OR descendant).
   *  Parent treats `true` as "submenu is alive — don't
   *  close me". */
  reportHover?: (hovered: boolean) => void
  onBack?: () => void
}

const SUBMENU_CLOSE_DELAY_MS = 220   // grace window after losing hover

function MenuLayer({
  x, y, parentLeft, items, onClose, autoFocus, root, label, reportHover, onBack, menuId,
}: LayerProps) {
  const ref = useRef<HTMLDivElement>(null)
  /** Which submenu item is currently expanded (by index in `items`). */
  const [openSub, setOpenSub] = useState<number | null>(null)
  const [focusSub, setFocusSub] = useState(false)
  const subTrigger = useRef<HTMLButtonElement | null>(null)
  /** Submenu anchor rect — used to position the sub-menu next to the parent row. */
  const [subAnchor, setSubAnchor] = useState<DOMRect | null>(null)
  /** True while cursor is anywhere inside THIS layer's div. */
  const [selfHovered, setSelfHovered] = useState(false)
  /** Keyboard focus also keeps an open submenu alive without pointer hover. */
  const [selfFocused, setSelfFocused] = useState(false)
  /** True when the open child submenu has pointer hover or focus, including descendants. */
  const [childHovered, setChildHovered] = useState(false)
  /** Adjusted position after flip-on-overflow measurement. */
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y })
  useEffect(() => {
    if (autoFocus) {
      const first = ref.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')
      const target = first ?? (label ? ref.current : null)
      target?.focus({ preventScroll: true })
    }
  }, [autoFocus, label])

  // ── Hover-driven submenu auto-close ────────────────────────────────────
  // Replaces the prior timer-juggling between parent/child layers. The new
  // model: we keep the open submenu alive while this layer or a descendant
  // has pointer hover or keyboard focus.
  // When both go false, we wait one grace window before closing — that
  // gives the cursor room to transit across the small gap from a parent
  // row to the submenu's outer div without losing it.
  useEffect(() => {
    if (openSub == null) return
    if (selfHovered || selfFocused || childHovered) return
    const t = window.setTimeout(() => setOpenSub(null), SUBMENU_CLOSE_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [openSub, selfHovered, selfFocused, childHovered])

  // Report combined pointer/focus state to keep every ancestor menu alive.
  useEffect(() => {
    reportHover?.(selfHovered || selfFocused || childHovered)
  }, [selfHovered, selfFocused, childHovered, reportHover])

  const cancelClose = useCallback(() => { /* no-op — kept for API */ }, [])
  const scheduleClose = useCallback(() => { /* no-op — kept for API */ }, [])

  // ── Flip if the menu would clip the viewport edge ────────────────────────
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const viewport = el.ownerDocument.defaultView
    if (!viewport) return
    setPos(placeContextMenu({ x, y, parentLeft, width: r.width, height: r.height,
      viewportWidth: viewport.innerWidth, viewportHeight: viewport.innerHeight }))
  }, [x, y, parentLeft])

  // ── Global listeners (root only): click-outside + Escape ─────────────────
  useEffect(() => {
    const viewport = ref.current?.ownerDocument.defaultView
    if (!root || !viewport) return
    const onDown = (event: MouseEvent) => {
      if (!isInsideMenu(event.target as Node | null, menuId)) onClose()
    }
    // The detail workspace stops bubbling keys. Consume Escape before it can
    // act on the underlying draft, including when the mouse-opened menu lacks focus.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      onClose()
    }
    // Viewport gestures can cancel pointerdown and suppress the following
    // mousedown. Close before the underlying gesture handles the pointer.
    viewport.addEventListener('pointerdown', onDown, true)
    viewport.addEventListener('contextmenu', onDown, true)
    viewport.addEventListener('keydown', onKey, true)
    return () => {
      viewport.removeEventListener('pointerdown', onDown, true)
      viewport.removeEventListener('contextmenu', onDown, true)
      viewport.removeEventListener('keydown', onKey, true)
    }
  }, [root, onClose, menuId])

  /** Row-hover: opens a submenu when its row is entered; switches to a new
   *  submenu when a different submenu row is entered. Hovering an action
   *  row IMMEDIATELY closes the currently-open submenu (so the user can
   *  see they're now on a non-submenu row — no timer needed because we
   *  know they've moved to a sibling action, not in transit).
   *  Cancelled by selfHovered going false → effect-driven close. */
  const handleRowEnter = (i: number, item: MenuItem, rowEl: HTMLButtonElement) => {
    if (item.kind === 'submenu' && !item.disabled) {
      subTrigger.current = rowEl
      setFocusSub(false)
      setOpenSub(i)
      setSubAnchor(rowEl.getBoundingClientRect())
    } else if (item.kind === 'action' && openSub != null && openSub !== i) {
      // User moved to a sibling action row — close the previously-open
      // submenu right away (the grace window is for transit GAPS only).
      setOpenSub(null)
    }
  }

  const handleEnterLayer = () => setSelfHovered(true)
  const handleLeaveLayer = () => setSelfHovered(false)

  return (
    <>
      <div
        ref={ref}
        role="menu"
        aria-label={label}
        tabIndex={label ? -1 : undefined}
        data-context-menu="true"
        data-context-menu-owner={menuId}
        className="fixed z-[9999] min-w-[220px] py-1 rounded-md
                   bg-gray-900 border border-gray-700 shadow-2xl text-gray-200
                   select-none"
        style={{ left: pos.left, top: pos.top }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' && onBack) {
            event.preventDefault()
            event.stopPropagation()
            onBack()
            return
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'))
          if (!rows.length) return
          const index = rows.indexOf(event.target as HTMLButtonElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
            : (index + rows.length + (event.key === 'ArrowUp' ? -1 : 1)) % rows.length
          event.preventDefault()
          event.stopPropagation()
          rows[next].focus()
        }}
        onMouseLeave={handleLeaveLayer}
        onMouseEnter={handleEnterLayer}
        onFocusCapture={() => setSelfFocused(true)}
        onBlurCapture={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSelfFocused(false)
        }}
      >
        {label && root && <div className="px-3 py-2 text-xs font-semibold text-gray-300">{label}</div>}
        {items.map((item, i) => {
          if (item.kind === 'separator') {
            return item.heading
              ? <div key={`sep-${i}`} role="presentation" className="mx-2 mt-1 border-t border-gray-700 px-1 pb-0.5 pt-1.5 text-[10px] font-medium text-gray-400">{item.heading}</div>
              : <div key={`sep-${i}`} role="separator" className="my-1 h-px bg-gray-800" />
          }
          const isOpen = openSub === i
          return (
            <Row
              key={`row-${i}-${item.label}`}
              item={item}
              isOpen={isOpen}
              onEnter={(e) => handleRowEnter(i, item, e.currentTarget)}
              onActivate={(row, fromKeyboard) => {
                if (item.kind === 'action' && !item.disabled) {
                  item.onSelect()
                  onClose()
                } else if (item.kind === 'submenu' && !item.disabled) {
                  // Pointer entry may already have opened this submenu. Keep
                  // click/Enter idempotently open and anchor keyboard activation.
                  subTrigger.current = row
                  setFocusSub(fromKeyboard)
                  setSubAnchor(row.getBoundingClientRect())
                  setOpenSub(i)
                }
              }}
            />
          )
        })}
      </div>

      {/* Submenu — sibling fixed-positioned layer so it can overflow the
          parent rect. We overlap the parent rect by a few px (subAnchor.right
          - 4) so the cursor never falls into a true "no-menu" gap mid-transit.
          reportHover reports pointer/focus activity anywhere in the child
          subtree so we keep our own openSub alive. */}
      {openSub != null && subAnchor && items[openSub].kind === 'submenu' && (
        <MenuLayer
          x={subAnchor.right - 4}
          y={subAnchor.top}
          parentLeft={subAnchor.left}
          items={(items[openSub] as MenuSubmenuItem).items}
          menuId={menuId}
          label={label ? (items[openSub] as MenuSubmenuItem).label : undefined}
          onClose={onClose}
          autoFocus={focusSub}
          reportHover={setChildHovered}
          onBack={() => {
            setOpenSub(null)
            setChildHovered(false)
            subTrigger.current?.focus()
          }}
        />
      )}
    </>
  )
}

// ── Single row ──────────────────────────────────────────────────────────────

/** A menu row supports pointer activation and focused Enter/Space/Right.
 * Submenu activation is idempotent; dismissal belongs to the owning menu. */
function Row({ item, isOpen, onEnter, onActivate }: {
  item:       MenuActionItem | MenuSubmenuItem
  isOpen:     boolean
  onEnter:    (e: React.MouseEvent<HTMLButtonElement>) => void
  onActivate: (row: HTMLButtonElement, fromKeyboard: boolean) => void
}) {
  const disabled = item.disabled === true
  // Theme: idle = gray-200 text on transparent; hover/active = white on blue-600.
  // Disabled rows: gray-600 with no hover effect. Matches the rest of the
  // app's menu styling (FileMenu / SnapMenu) without the all-blue tint.
  const rowClass = disabled
    ? 'text-gray-600 cursor-default'
    : isOpen
      ? 'bg-blue-600 text-white cursor-default'
      : 'text-gray-200 cursor-default hover:bg-blue-600 hover:text-white'

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      aria-disabled={disabled}
      aria-haspopup={item.kind === 'submenu' ? 'menu' : undefined}
      aria-expanded={item.kind === 'submenu' ? isOpen : undefined}
      title={item.kind === 'action' ? item.disabledReason ?? item.description : undefined}
      aria-description={item.kind === 'action' ? item.disabledReason ?? item.description : undefined}
      className={`group flex w-full items-center gap-2 px-3 py-1 text-left text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${rowClass}`}
      onMouseEnter={onEnter}
      onClick={(e) => { if (!disabled) { e.stopPropagation(); onActivate(e.currentTarget, false) } }}
      onKeyDown={event => {
        if (!disabled && (event.key === 'Enter' || event.key === ' ' || item.kind === 'submenu' && event.key === 'ArrowRight')) {
          event.preventDefault(); event.stopPropagation(); onActivate(event.currentTarget, true)
        }
      }}
    >
      <span aria-hidden="true" className="inline-flex w-4 shrink-0 justify-center">{item.icon ?? contextCommandIcon(item.label)}</span>
      <span className="flex-1 truncate">{item.label}</span>
      {item.kind === 'action' && item.shortcut
        ? <span className={`text-[11px] font-mono tabular-nums
              ${disabled
                ? 'text-gray-700'
                : isOpen ? 'text-blue-100' : 'text-gray-500 group-hover:text-blue-100'}`}>
            {item.shortcut}
          </span>
        : null}
      {item.kind === 'submenu'
        ? <span aria-hidden="true" className={`text-[10px] ${disabled ? 'text-gray-700' : 'text-gray-400 group-hover:text-white'}`}>▶</span>
        : null}
    </button>
  )
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** The root and sibling submenus share an owner, even in a detached document. */
function isInsideMenu(node: Node | null, menuId: string): boolean {
  let n: Node | null = node
  while (n) {
    if (n.nodeType === 1 && (n as Element).getAttribute('data-context-menu-owner') === menuId) return true
    n = n.parentNode
  }
  return false
}

// ── Convenience hook ────────────────────────────────────────────────────────

/**
 * Tiny helper for components that need to open a context menu in response
 * to a `onContextMenu` event. Manages position + open state in one tidy call.
 */
export function useContextMenu() {
  const [state, setState] = useState<{ x: number; y: number } | null>(null)
  const open = useCallback((e: { clientX: number; clientY: number; preventDefault?: () => void }) => {
    e.preventDefault?.()
    setState({ x: e.clientX, y: e.clientY })
  }, [])
  const close = useCallback(() => setState(null), [])
  return { state, open, close, isOpen: state != null }
}
