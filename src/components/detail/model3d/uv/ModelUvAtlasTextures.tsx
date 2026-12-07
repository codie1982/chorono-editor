'use client'

import { useRef, useState } from 'react'
import type { Asset } from '@/lib/asset/types'
import type { ModelUvTextureLink } from '@/lib/model3d/uv/uvTextureAssets'
import { STATIC_IMAGE_ACCEPT } from '@/lib/import/acceptFormats'
import DropdownButton from '@/components/TopToolbar/DropdownButton'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { ModelTextureAssetLibrary } from '../texture/ModelTextureAssetLibrary'
import { useModelTextureImports } from '../texture/useModelTextureImports'
import styles from '../ModelTaskWorkspace.module.css'

export interface UvMaterialTextureRow {
  readonly key: string
  readonly name: string
  readonly binding: string
  readonly editUnavailable?: string
  readonly active: boolean
  preview(): void
  edit(): void
  material(): void
}

export interface UvTextureActions {
  readonly scope: string
  readonly disabled: boolean
  readonly assets: readonly Asset[]
  readonly activeReferenceId?: string
  readonly singleImage: boolean
  readonly destinationLabel: string
  readonly replacedImageName?: string
  readonly materialImages: readonly UvMaterialTextureRow[]
  selectReference(id: string): void
  create(tile: number): void
  add(tile: number, images: readonly Asset[]): void
  open(link: ModelUvTextureLink, asset: Asset): void
  remove(link: ModelUvTextureLink): void
}

/** Import into the destination selected in the UV inspector. An atlas
 * reference accepts multiple assets; each material input owns one image. */
export function ModelUvAtlasTextures({ id, tile, links, actions, showImages = true }: {
  id: string
  tile: number
  links: readonly ModelUvTextureLink[]
  actions: UvTextureActions
  showImages?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [library, setLibrary] = useState(false)
  const { busy, error, setError, importImages } = useModelTextureImports()
  const choices = actions.assets.filter(asset => asset.type === 'image' && (actions.singleImage
    ? !asset.editableImage || asset.editableImage.frames.length === 1
    : !links.some(link => link.assetId === asset.id)))
  const edit = (link: ModelUvTextureLink, asset: Asset) => {
    if (actions.disabled || busy) return
    actions.selectReference(asset.id)
    actions.open(link, asset)
  }
  return <div id={id}>
    <div className={styles.uvActions}>
      <input ref={input} type="file" accept={STATIC_IMAGE_ACCEPT} multiple={!actions.singleImage} hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (!actions.disabled) void importImages(files, assets => actions.add(tile, assets))
        }} />
      <DropdownButton label={showImages ? 'Add texture…' : 'Choose source…'} appearance="desktop-menu" disabled={actions.disabled || busy}
        sections={[{ label: actions.destinationLabel, items: [
          { kind: 'action', label: 'Create Texture', icon: <WelcomeIcon name="plus" size={15} />, onSelect: () => actions.create(tile) },
          { kind: 'action', label: 'Asset Library…', icon: <WelcomeIcon name="assets" size={15} />, onSelect: () => setLibrary(open => !open) },
          { kind: 'action', label: 'Import Image…', icon: <WelcomeIcon name="folder" size={15} />, onSelect: () => input.current?.click() },
        ] }]} />
    </div>
    {actions.replacedImageName && <p className={styles.muted}>Replaces {actions.replacedImageName} in this input.</p>}
    {library && <ModelTextureAssetLibrary assets={choices} disabled={actions.disabled || busy} onSelect={asset => {
      try {
        actions.add(tile, [asset])
        setError('')
        setLibrary(false)
      } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    }} />}
    {showImages && (!!links.length || !!actions.materialImages.length) && <ul className={styles.uvTextureList} aria-label="Textures on this tile">
      {actions.materialImages.map(row => <li key={row.key} className={styles.uvTextureRow}>
        <button type="button" className={styles.listButton} aria-pressed={row.active}
          onClick={row.preview} onDoubleClick={() => { if (!actions.disabled && !busy && !row.editUnavailable) row.edit() }}>
          <strong>{row.name}</strong><span>{row.binding}</span>
          {row.editUnavailable && <span>{row.editUnavailable}</span>}
        </button>
        <button type="button" className={styles.listButton} aria-label={`Edit ${row.name}`} title={row.editUnavailable ?? `Open ${row.name} in Texture Edit`}
          disabled={actions.disabled || busy || !!row.editUnavailable} onClick={row.edit}><WelcomeIcon name="edit" size={15} /> Edit Texture</button>
        <button type="button" className={styles.listButton} disabled={actions.disabled || busy} onClick={row.material}>Open in Material</button>
      </li>)}
      {links.map(link => {
        const asset = actions.assets.find(value => value.id === link.assetId)
        if (!asset) return null
        return <li key={link.assetId} className={styles.uvTextureRow}>
          <button type="button" className={styles.listButton} aria-pressed={actions.activeReferenceId === asset.id}
            onClick={() => actions.selectReference(asset.id)} onDoubleClick={() => edit(link, asset)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.repeat) { event.preventDefault(); event.stopPropagation(); edit(link, asset) }
            }}>
            <strong>{asset.name}</strong><span>Atlas Reference</span>
          </button>
          <button type="button" className={styles.listButton} aria-label={`Edit ${asset.name}`} title={`Open ${asset.name} in Texture Edit`} disabled={actions.disabled || busy}
            onClick={() => edit(link, asset)}><WelcomeIcon name="edit" size={15} /></button>
          <button type="button" className={styles.listButton} aria-label={`Remove ${asset.name} from UV tile`} title={`Remove the image link from UV tile ${tile}`} disabled={actions.disabled || busy}
            onClick={() => actions.remove(link)}><WelcomeIcon name="trash" size={15} /></button>
        </li>
      })}
    </ul>}
    {busy && <p role="status">Importing textures…</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}
