'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { Asset } from '@/lib/types'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DesktopGalleryCard, type DesktopGalleryActions } from '@/components/desktop/DesktopGalleryCard'
import styles from './imageEditor.module.css'

/** Open one current-project image by asset identity. The preview borrows its
 * URL and the editable recipe supplies its canvas size and frame count. */
function ImageGalleryCard({ asset, disabled, onOpen, actions }: {
  asset: Asset
  disabled: boolean
  onOpen(asset: Asset): void
  actions?: DesktopGalleryActions
}) {
  const detailsId = useId()
  const { width, height } = asset.editableImage ?? asset
  const frameCount = asset.editableImage?.frames.length ?? 0
  const kind = frameCount > 1 ? `Sprite · ${frameCount} frames` : asset.type === 'spriteSheet' ? 'Sprite sheet' : 'Image'
  return <DesktopGalleryCard name={asset.name} openLabel={`Open texture ${asset.name}`} descriptionId={detailsId}
    disabled={disabled} onOpen={() => onOpen(asset)} actions={actions} removeLabel="Delete…">
      <span className="desktop-viewport-image" aria-hidden="true">
        {asset.url ? <img src={asset.url} alt="" draggable={false} loading="lazy" decoding="async" />
          : <WelcomeIcon name="image" size={34} />}
      </span>
      <span className="desktop-viewport-caption">
        <span>{asset.name}</span>
        <small id={detailsId}>{width && height ? `${width} × ${height} px · ${kind}` : kind}</small>
      </span>
  </DesktopGalleryCard>
}

/** The desktop Image Editor landing view uses the project scene gallery
 * layout. File opening and draft state stay with the owning workspace. */
export function TextureProjectGallery({ projects, sources, loading, messages, focusNew, onNew, onOpen, onOpenPackage, getActions }: {
  projects: readonly Asset[]
  sources: readonly Asset[]
  loading: boolean
  messages?: ReactNode
  focusNew: boolean
  onNew(): void
  onOpen(asset: Asset): void
  onOpenPackage(): void
  getActions?(asset: Asset): DesktopGalleryActions
}) {
  const titleId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const create = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    (focusNew ? create : title).current?.focus({ preventScroll: true })
  }, [focusNew])

  return <section aria-labelledby={titleId} className={`absolute inset-0 flex min-w-0 ${styles.projectGallery}`}>
    <div className="desktop-workspace-gallery min-w-0 flex-1 overflow-auto px-5 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="desktop-project-column-title mb-4 flex-wrap">
          <h1 ref={title} id={titleId} tabIndex={-1} className="text-xl font-semibold">Image Editor</h1>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="desktop-project-button" disabled={loading} onClick={onOpenPackage}>Open source document</button>
            <button ref={create} type="button" className="desktop-project-button desktop-primary inline-flex min-h-8 items-center gap-1.5"
              disabled={loading} onClick={onNew}><WelcomeIcon name="plus" size={15} /> New image</button>
          </div>
        </header>
        {messages}
        <div className="space-y-6">
          <section aria-label="Saved work">
            <h2 className="mb-3 text-sm font-semibold">Project images</h2>
            {projects.length ? <ul className="desktop-viewport-grid" aria-label="Project images">
              {projects.map(asset => <ImageGalleryCard key={asset.id} asset={asset} disabled={loading} onOpen={onOpen} actions={getActions?.(asset)} />)}
            </ul> : <p className="desktop-muted rounded-md border border-dashed border-[var(--desktop-line)] px-4 py-6 text-sm">No saved images or sprites in this project yet.</p>}
          </section>
          {sources.length > 0 && <section aria-label="Source files">
            <h2 className="mb-3 text-sm font-semibold">Image sources</h2>
            <ul className="desktop-viewport-grid" aria-label="Image sources">
              {sources.map(asset => <ImageGalleryCard key={asset.id} asset={asset} disabled={loading} onOpen={onOpen} actions={getActions?.(asset)} />)}
            </ul>
          </section>}
        </div>
      </div>
    </div>
  </section>
}
