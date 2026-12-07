'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAssetCache } from '@/app/hooks/useAssetCache'
import type { Asset } from '@/lib/asset/types'
import type { ModelContentInstance } from '@/lib/model3d/content/types'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { Model3DResource } from '@/lib/model3d/types'
import { uvTileOrigin } from '@/lib/model3d/uv/uvTiles'
import styles from '../ModelTaskWorkspace.module.css'

/**
 * Own the tile picker above the preview variants so switching a UDIM keeps
 * keyboard focus while the image or bake result below it is replaced.
 */
export function ModelTexturePreviewDock({ tile, tiles, onTile, children, imageStrip }: {
  tile: number; tiles: readonly number[]; onTile(tile: number): void; children: ReactNode; imageStrip?: ReactNode
}) {
  const [u, v] = uvTileOrigin(tile)
  return <div className={styles.texturePreviewDock}>
    {imageStrip}
    {tiles.length > 1 && <div className={styles.textureTileBar}>
      <label>Texture tile
        <select value={tile} onChange={event => onTile(Number(event.target.value))}>
          {tiles.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      <span className={styles.textureTileAddress} aria-live="polite">U {u} · V {v}</span>
    </div>}
    <div className={styles.texturePreviewBody}>{children}</div>
  </div>
}

/** Draw borrowed embedded or project image pixels, keeping the source aspect
 * ratio. The caller's media session owns the decoded project image. */
export function ModelTexturePreview({ resource, index, linked, asset }: {
  resource?: Model3DResource
  index?: number
  linked?: { name?: string; image?: HTMLImageElement }
  asset?: Asset
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>()
  const demand = useMemo(() => asset ? [asset] : [], [asset])
  const assetElement = useAssetCache(demand).get(asset?.id ?? '')
  const name = asset?.name ?? (linked ? linked.name : index === undefined ? undefined : resource?.inventory?.textures[index])
  const image = assetElement instanceof HTMLImageElement ? assetElement : linked?.image
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    context?.clearRect(0, 0, 512, 512)
    try {
      if (context && image?.naturalWidth && image.naturalHeight) {
        const width = image.naturalWidth, height = image.naturalHeight, scale = Math.min(512 / width, 512 / height)
        context.drawImage(image, (512 - width * scale) / 2, (512 - height * scale) / 2, width * scale, height * scale)
        setDimensions({ width, height })
      } else setDimensions(context && !asset && !linked && index !== undefined ? resource?.drawTexturePreview?.(context, index, 512, 512) : undefined)
    } catch { setDimensions(undefined) }
  }, [resource, index, image, linked, asset])
  return <section aria-label="Texture preview" className={styles.preview}>
    <div className={styles.previewBar}><strong>{name ?? 'Texture Preview'}</strong><span className={styles.muted}>{asset ? 'Atlas Reference' : linked ? 'Texture Set source' : 'Embedded image'}</span></div>
    <div className={styles.previewStage}>
      {name && <canvas ref={canvas} width={512} height={512} role="img" aria-label={`${name} preview`} hidden={!dimensions} />}
      {!dimensions && <p>{name ? 'Preview is unavailable for this image.' : linked ? 'Link a project image or add a layer to the Texture Set.' : 'Select a model with embedded textures.'}</p>}
    </div>
    {dimensions && <div className={styles.previewFooter}>{dimensions.width} × {dimensions.height} px</div>}
  </section>
}

/** Read the selected image's actual bindings across scene instances sharing its asset. */
export function ModelTextureInspector({ target, resource, index, instances, onSelect, children }: {
  target?: string; resource?: Model3DResource; index?: number; instances: readonly ModelContentInstance[]; onSelect(index: number): void
  children?: ReactNode
}) {
  const inventory = resource?.inventory
  const bindings = index === undefined ? [] : instances.flatMap(instance => Object.entries(instance.materials).flatMap(([id, material]) => {
    const inputs = MODEL_TEXTURE_INPUTS.filter(([field]) => material[field] === index).map(([, label]) => label)
    return inputs.length ? [{ instance: instance.name, id, inputs }] : []
  }))
  return <section aria-label="Texture inspector" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No model selected'}</h2></header>
    {children}
    {index !== undefined && <div className={styles.section}><h3>Texture Asset</h3>
      <label className={styles.field}>Image<select value={index} onChange={event => onSelect(Number(event.target.value))}>
        {inventory?.textures.map((name, value) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <dl className={styles.facts}><dt>Color space</dt><dd>{inventory?.textureColorSpaces[index] === 'srgb' ? 'sRGB' : 'Linear'}</dd>
        <dt>Material uses</dt><dd>{bindings.length}</dd></dl>
    </div>}
    {bindings.length > 0 && <div className={styles.section}><h3>Material Inputs</h3>
      <ul className={styles.list}>{bindings.map(({ instance, id, inputs }, i) => <li key={i}>
        {instance} / {id} <span className={styles.muted}>· {inputs.join(', ')}</span>
      </li>)}</ul>
    </div>}
  </section>
}
