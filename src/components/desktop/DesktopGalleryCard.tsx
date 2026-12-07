'use client'

import { useRef, type ReactNode } from 'react'
import ContextMenu, { useContextMenu } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { contextMenuAnchor, isContextKey, projectAction } from './projectMenus'

export interface DesktopGalleryActions {
  rename(): void
  duplicate(): void
  remove(): void
  duplicateDisabled?: boolean
  removeDisabled?: boolean
}

/** Reuse the card's pointer, overflow and keyboard menu across project galleries.
 * The gallery owns labels, contents and the actual document operations. */
export function DesktopGalleryCard({ name, openLabel = name, descriptionId, disabled, active, onOpen, actions,
  onRename, removeLabel = 'Remove…', children }: {
  name: string
  openLabel?: string
  descriptionId: string
  disabled?: boolean
  active?: boolean
  onOpen(): void
  actions?: DesktopGalleryActions
  onRename?(): void
  removeLabel?: string
  children: ReactNode
}) {
  const menu = useContextMenu()
  const card = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const rename = actions?.rename ?? onRename
  return <li className="desktop-viewport-card" data-active={active || undefined}
    onContextMenu={actions && !disabled ? event => { trigger.current = card.current; menu.open(event) } : undefined}>
    <button ref={card} type="button" className="desktop-viewport-open" disabled={disabled}
      aria-current={active ? 'true' : undefined} aria-keyshortcuts={actions ? 'Shift+F10 F2' : rename ? 'F2' : undefined}
      title={name} aria-label={openLabel} aria-describedby={descriptionId} onClick={onOpen} onKeyDown={event => {
        if (actions && isContextKey(event)) {
          event.preventDefault(); trigger.current = event.currentTarget; menu.open(contextMenuAnchor(event.currentTarget))
        }
        if (rename && event.key === 'F2') { event.preventDefault(); rename() }
      }}>{children}</button>
    {actions ? <button type="button" className="desktop-viewport-rename desktop-menu-trigger"
      aria-label={`Actions for ${name}`} aria-haspopup="menu" aria-expanded={!!menu.state}
      title="More actions" disabled={disabled}
      onClick={event => {
        trigger.current = event.currentTarget
        if (menu.state) menu.close()
        else menu.open(contextMenuAnchor(event.currentTarget))
      }}><WelcomeIcon name="more" size={16} /></button>
      : rename && <button type="button" className="desktop-viewport-rename desktop-menu-trigger" aria-label={`Rename ${name}`}
        title="Rename viewport (F2)" disabled={disabled} onClick={rename}><WelcomeIcon name="edit" size={14} /></button>}
    {!disabled && menu.state && actions && <ContextMenu {...menu.state} label={`${name} actions`}
      portalTarget={card.current?.closest('dialog') ?? undefined} items={[
        projectAction('Open', 'arrow', onOpen),
        projectAction('Rename…', 'edit', actions.rename),
        projectAction('Duplicate', 'copy', actions.duplicate, actions.duplicateDisabled),
        { kind: 'separator' },
        projectAction(removeLabel, 'trash', actions.remove, actions.removeDisabled),
      ]} onClose={() => {
        if (card.current?.ownerDocument.activeElement?.closest('[data-context-menu]')) trigger.current?.focus({ preventScroll: true })
        menu.close()
      }} autoFocus />}
  </li>
}
