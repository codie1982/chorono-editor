'use client'

import { useEffect, useRef } from 'react'
import AssetThumbnail from '@/components/panels/assets/AssetThumbnail'
import type { Asset } from '@/lib/asset/types'
import type { Model3DResource } from '@/lib/model3d/types'
import styles from '../ModelTaskWorkspace.module.css'

export interface ModelTexturePreviewItem {
  key: string
  name: string
  binding: string
  active: boolean
  asset?: Asset
  embedded?: { index: number }
  editUnavailable?: string
  preview(): void
  edit(): void
}

/** Borrow decoded model pixels only while the thumbnail is in the visible
 * strip. Its small canvas has no independent renderer or GPU lifecycle. */
function EmbeddedThumbnail({ resource, index }: { resource: Model3DResource; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !resource.drawTexturePreview) return
    const draw = () => {
      try {
        const ctx = canvas.getContext('2d')
        if (ctx) resource.drawTexturePreview?.(ctx, index, canvas.width, canvas.height)
      } catch {
        // A texture may have pixels for live shading without a readable image.
      }
    }
    if (typeof IntersectionObserver === 'undefined') { draw(); return }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { draw(); observer.disconnect() }
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [resource, index])
  return <canvas ref={ref} width={64} height={40} aria-hidden="true" />
}

/** Pick the active texture and open that exact assignment in Image Editor.
 * The UV workspace owns edit availability, binding and selection. */
export function ModelTexturePreviewStrip({ items, resource, disabled }: {
  items: readonly ModelTexturePreviewItem[]
  resource?: Model3DResource
  disabled?: boolean
}) {
  if (!items.length) return null
  const selected = items.find(item => item.active)
  return <div className={styles.texturePreviewStrip}>
    <ul aria-label="Model textures">
      {items.map(item => <li key={item.key}>
        <button type="button" className={styles.textureThumbnail} aria-pressed={item.active}
          title={`${item.name} · ${item.binding}`} onClick={item.preview}>
          <span className={styles.textureThumbnailImage} aria-hidden="true">
            {item.asset ? <AssetThumbnail asset={item.asset} />
              : item.embedded && resource ? <EmbeddedThumbnail resource={resource} index={item.embedded.index} /> : null}
          </span>
          <span className={styles.textureThumbnailLabels}><strong>{item.name}</strong><span>{item.binding}</span></span>
        </button>
      </li>)}
    </ul>
    <button type="button" className={styles.listButton} title={selected?.editUnavailable ?? 'Open the selected texture in Image Editor'}
      disabled={disabled || !selected || !!selected.editUnavailable} onClick={selected?.edit}>Edit Texture</button>
  </div>
}
