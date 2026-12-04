'use client'

import { useId, useState } from 'react'
import type { Asset } from '@/lib/asset/types'
import { startTextureDrag } from '@/components/panels/assets/textureAssetDrag'
import AssetThumbnail from '@/components/panels/assets/AssetThumbnail'
import styles from '../ModelTaskWorkspace.module.css'

/** Pick or drag an existing project image. The calling atlas or material
 * control validates its destination and owns the actual source edit. */
export function ModelTextureAssetLibrary({ assets, onSelect, disabled }: {
  assets: readonly Asset[]
  onSelect(asset: Asset): void
  disabled?: boolean
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const search = query.trim().toLocaleLowerCase()
  const images = assets.filter(asset => asset.type === 'image' && asset.name.toLocaleLowerCase().includes(search))
  return <section aria-labelledby={id} className={styles.textureAssetLibrary}>
    <div id={id}>Texture Asset Library</div>
    <input aria-label="Search texture images" placeholder="Search images" value={query}
      onChange={event => setQuery(event.target.value)} />
    {images.length === 0 && <p>No matching project images.</p>}
    <ul>{images.map(asset => <li key={asset.id}>
      <button type="button" disabled={disabled} draggable={!disabled} aria-label={`Choose image ${asset.name}`}
        onDragStart={event => startTextureDrag(event, asset)} onClick={() => onSelect(asset)}
        title={`Choose ${asset.name} or drag it onto a model to assign Base Color`}>
        <span aria-hidden="true"><AssetThumbnail asset={asset} /></span>{asset.name}
      </button>
    </li>)}</ul>
  </section>
}
