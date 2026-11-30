'use client'

import { useId } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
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
  onNew?(): void
}

/** A card uses the newest local capture, then its saved image, then a
 * dimension-specific placeholder. Card activation opens the named scene. */
function ViewportTile({ scene, gallery }: { scene: ViewportCard; gallery: ViewportGalleryProps }) {
  const { kind, images, projectKey, savedPaths, busy, onOpen, onRename } = gallery
  const captured = images.get(kind + ':' + scene.id)
  const saved = useSavedViewportPreview(captured ? undefined : projectKey, savedPaths.get(scene.id), gallery.recent)
  const image = captured ?? saved.url
  const sizeId = useId()
  return <li className="desktop-viewport-card" data-active={scene.active || undefined}>
    <button type="button" className="desktop-viewport-open" disabled={busy} aria-current={scene.active ? 'true' : undefined}
      title={scene.name} aria-label={scene.name} aria-describedby={sizeId} onClick={() => onOpen(scene.id)} onKeyDown={event => {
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
