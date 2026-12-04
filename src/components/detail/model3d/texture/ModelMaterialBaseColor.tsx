'use client'

import { useRef, useState } from 'react'
import type { Asset } from '@/lib/asset/types'
import { STATIC_IMAGE_ACCEPT } from '@/lib/import/acceptFormats'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelTextureAssetLibrary } from './ModelTextureAssetLibrary'
import { useModelTextureImports } from './useModelTextureImports'
import styles from '../ModelTaskWorkspace.module.css'

/** Expose the selected material slot's Base Color source and the shared
 * Texture Edit action. Other users of the material keep their own bindings. */
export function ModelMaterialBaseColor({ assets, imageId, source, disabled, onSource, onEdit }: {
  assets: readonly Asset[]
  imageId?: string
  source?: 'Material Graph' | 'Assignment image' | 'Available to link'
  disabled: boolean
  onSource(asset?: Asset): void
  onEdit(): void
}) {
  const [library, setLibrary] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const { busy, error, importImages } = useModelTextureImports()
  const locked = disabled || busy
  const name = assets.find(asset => asset.id === imageId)?.name
  return <section className={styles.section} aria-label="Base Color image">
    <h3>Base Color image</h3>
    {name && <div>
      <p>{name}</p>
      {source && <small className={styles.muted}>{source}</small>}
    </div>}
    <input ref={input} hidden type="file" accept={STATIC_IMAGE_ACCEPT}
      onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file && !disabled) void importImages([file], ([image]) => {
          onSource(image)
          setLibrary(false)
        })
      }} />
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} aria-expanded={library}
        disabled={locked} onClick={() => setLibrary(open => !open)}
        title="Choose an existing project image for this material slot"><WelcomeIcon name="assets" size={15} /> Asset Library…</button>
      <button type="button" className={styles.listButton} disabled={locked} onClick={() => input.current?.click()}
        title="Import a local image and assign it to this material slot"><WelcomeIcon name="folder" size={15} /> Import Image…</button>
      {name && <>
        <button type="button" className={styles.listButton} disabled={locked} onClick={onEdit}
          title="Edit the selected Base Color in Texture Edit"><WelcomeIcon name="edit" size={15} /> Edit Texture</button>
        <button type="button" className={styles.listButton} disabled={locked} onClick={() => onSource()}
          aria-label="Remove Base Color image" title="Remove the image from this material slot"><WelcomeIcon name="trash" size={15} /></button>
      </>}
    </div>
    {library && <ModelTextureAssetLibrary assets={assets} disabled={locked} onSelect={asset => {
      onSource(asset)
      setLibrary(false)
    }} />}
    {busy && <p role="status">Importing Base Color image…</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
