'use client'

import { useId, useRef } from 'react'
import ContextMenu, { useContextMenu } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { contextMenuAnchor, isContextKey, projectAction } from './projectMenus'
import { useSavedViewportPreview, type ViewportKind } from './viewportPreviews'

/** Card layout is a presentation preference for the 2D workspace. */
export type ViewportGalleryLayout = 'mosaic' | 'grid'

export type ViewportCard = { id: string; name: string; active?: boolean; size: { width: number; height: number } }

export type ViewportGalleryProps = {
  kind: ViewportKind
  layout?: ViewportGalleryLayout
  scenes: readonly ViewportCard[]
  images: ReadonlyMap<string, string>
  savedPaths: ReadonlyMap<string, string>
  projectKey?: string
  recent?: boolean
  busy?: boolean
  createDisabled?: boolean
  onOpen(id: string): void
  onRename?(id: string): void
  onDuplicate?(id: string): void
  onRemove?(id: string): void
  onNew?(): void
}

/** Show the latest scene capture and open the scene on activation. Editable
 * galleries also offer scene actions from the card's context menu. */
function ViewportTile({ scene, gallery }: { scene: ViewportCard; gallery: ViewportGalleryProps }) {
  const { kind, images, projectKey, savedPaths, busy, onOpen, onRename, onDuplicate, onRemove } = gallery
  const captured = images.get(kind + ':' + scene.id)
  const saved = useSavedViewportPreview(captured ? undefined : projectKey, savedPaths.get(scene.id), gallery.recent)
  const image = captured ?? saved.url
  const sizeId = useId()
  const menu = useContextMenu()
  const cardButton = useRef<HTMLButtonElement>(null)
  const hasActions = !!(onRename && onDuplicate && onRemove)
  return <li className="desktop-viewport-card" data-active={scene.active || undefined}
    onContextMenu={hasActions && !busy ? menu.open : undefined}>
    <button type="button" className="desktop-viewport-open" disabled={busy} aria-current={scene.active ? 'true' : undefined}
      ref={cardButton} aria-keyshortcuts={hasActions ? 'Shift+F10 F2' : onRename ? 'F2' : undefined}
      title={scene.name} aria-label={scene.name} aria-describedby={sizeId} onClick={() => onOpen(scene.id)} onKeyDown={event => {
        if (hasActions && isContextKey(event)) { event.preventDefault(); menu.open(contextMenuAnchor(event.currentTarget)) }
        if (onRename && event.key === 'F2') { event.preventDefault(); onRename(scene.id) }
      }}>
      <span ref={saved.ref} className="desktop-viewport-image"
        style={gallery.layout === 'mosaic' ? { aspectRatio: `${scene.size.width} / ${scene.size.height}` } : undefined}>
        {image ? <img src={image} alt="" /> : <WelcomeIcon name={kind === '2d' ? 'viewport' : 'box'} size={34} />}
      </span>
      <span className="desktop-viewport-caption">
        <span>{scene.name}</span>
        <small id={sizeId}>{scene.size.width} × {scene.size.height}</small>
      </span>
    </button>
    {onRename && <button type="button" className="desktop-viewport-rename desktop-menu-trigger" aria-label={`Rename ${scene.name}`}
      title="Rename viewport (F2)" disabled={busy} onClick={() => onRename(scene.id)}><WelcomeIcon name="edit" size={14} /></button>}
    {!busy && menu.state && onRename && onDuplicate && onRemove && <ContextMenu {...menu.state} label={`${scene.name} actions`}
      portalTarget={cardButton.current?.closest('dialog') ?? undefined}
      items={[
        projectAction('Open', 'arrow', () => onOpen(scene.id)),
        projectAction('Rename…', 'edit', () => onRename(scene.id)),
        projectAction('Duplicate', 'copy', () => onDuplicate(scene.id)),
        { kind: 'separator' },
        projectAction('Remove…', 'trash', () => onRemove(scene.id)),
      ]}
      onClose={() => {
        if (cardButton.current?.ownerDocument.activeElement?.closest('[data-context-menu]')) cardButton.current.focus({ preventScroll: true })
        menu.close()
      }} autoFocus />}
  </li>
}

/** Shared keyboard-operable scene cards. The 2D workspace can use columns
 * with variable heights while Home and Modeling use equal tiles. */
export function DesktopViewportGallery(props: ViewportGalleryProps & { showNewCard?: boolean }) {
  const label = props.kind === '2d' ? '2D' : '3D'
  return <ul className="desktop-viewport-grid" data-layout={props.layout ?? 'grid'} aria-label={props.kind === '2d' ? 'Project 2D viewports' : 'Project 3D scenes'}>
    {props.scenes.map(scene => <ViewportTile key={scene.id} scene={scene} gallery={props} />)}
    {props.onNew && props.showNewCard !== false && <li>
      <button type="button" className="desktop-viewport-new"
        disabled={props.busy || props.createDisabled} onClick={props.onNew}>
        <WelcomeIcon name="plus" size={24} /><span>New {label} viewport</span>
      </button>
    </li>}
  </ul>
}
