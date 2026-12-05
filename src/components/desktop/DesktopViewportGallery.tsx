'use client'

import { useId } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DesktopGalleryCard } from './DesktopGalleryCard'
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
  removeDisabled?: boolean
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
  return <DesktopGalleryCard name={scene.name} descriptionId={sizeId} active={scene.active} disabled={busy}
    onOpen={() => onOpen(scene.id)} onRename={onRename && (() => onRename(scene.id))}
    removeLabel={kind === '2d' ? 'Delete…' : 'Remove…'}
    actions={onRename && onDuplicate && onRemove ? {
      rename: () => onRename(scene.id), duplicate: () => onDuplicate(scene.id), remove: () => onRemove(scene.id),
      duplicateDisabled: gallery.createDisabled, removeDisabled: gallery.removeDisabled,
    } : undefined}>
      <span ref={saved.ref} className="desktop-viewport-image"
        style={gallery.layout === 'mosaic' ? { aspectRatio: `${scene.size.width} / ${scene.size.height}` } : undefined}>
        {image ? <img src={image} alt="" /> : <WelcomeIcon name={kind === '2d' ? 'viewport' : 'box'} size={34} />}
      </span>
      <span className="desktop-viewport-caption">
        <span>{scene.name}</span>
        <small id={sizeId}>{scene.size.width} × {scene.size.height}</small>
      </span>
  </DesktopGalleryCard>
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
