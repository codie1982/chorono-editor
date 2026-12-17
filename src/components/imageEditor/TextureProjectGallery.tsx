'use client'

import { useId, type ReactNode } from 'react'
import type { Asset } from '@/lib/types'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DesktopGalleryCard, type DesktopGalleryActions } from '@/components/desktop/DesktopGalleryCard'
import { DesktopDocumentGallery, type GalleryTools } from '@/components/desktop/DesktopDocumentGallery'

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
      <span className="desktop-viewport-image" style={{ aspectRatio: width && height ? width + " / " + height : "1" }} aria-hidden="true">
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
export function TextureProjectGallery({ tools, projects, sources, loading, messages, focusNew, onNew, onOpen, onOpenPackage, getActions }: {
  tools: GalleryTools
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
  return <DesktopDocumentGallery kind="image" tools={{ ...tools, onOpenSource: onOpenPackage }} onNew={onNew}
    busy={loading} focusNew={focusNew} empty={!projects.length}>
        {messages}
        <div className="space-y-6">
          {!!projects.length && <section aria-label="Saved work">
            <h2 className="mb-3 text-sm font-semibold">Project images</h2>
            <ul className="desktop-viewport-grid" data-layout={tools.layout} aria-label="Project images">
              {projects.map(asset => <ImageGalleryCard key={asset.id} asset={asset} disabled={loading} onOpen={onOpen} actions={getActions?.(asset)} />)}
            </ul>
          </section>}
          {sources.length > 0 && <section aria-label="Source files">
            <h2 className="mb-3 text-sm font-semibold">Image sources</h2>
            <ul className="desktop-viewport-grid" data-layout={tools.layout} aria-label="Image sources">
              {sources.map(asset => <ImageGalleryCard key={asset.id} asset={asset} disabled={loading} onOpen={onOpen} actions={getActions?.(asset)} />)}
            </ul>
          </section>}
        </div>
  </DesktopDocumentGallery>
}
