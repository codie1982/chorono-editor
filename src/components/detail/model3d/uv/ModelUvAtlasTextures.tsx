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

export interface UvTextureActions {
  readonly scope: string
  readonly disabled: boolean
  readonly assets: readonly Asset[]
  create(tile: number, select: (id: string) => void): void
  add(tile: number, images: readonly Asset[]): void
  open(link: ModelUvTextureLink, asset: Asset, select: (id: string) => void): void
  remove(link: ModelUvTextureLink): void
}

/** Own the multi-file chooser while the exact atlas tile is open. The draft
 * adopts all results in one command, or releases them all on failure/cancel. */
export function ModelUvAtlasTextures({ id, tile, links, activeId, actions, onSelect }: {
  id: string
  tile: number
  links: readonly ModelUvTextureLink[]
  activeId?: string
  actions: UvTextureActions
  onSelect(id: string): void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [library, setLibrary] = useState(false)
  const { busy, error, setError, importImages } = useModelTextureImports()
  const choices = actions.assets.filter(asset => asset.type === 'image' && !links.some(link => link.assetId === asset.id))
  const edit = (link: ModelUvTextureLink, asset: Asset) => {
    if (actions.disabled || busy) return
    onSelect(asset.id)
    actions.open(link, asset, onSelect)
  }
  return <section id={id} aria-label="UV textures" className={styles.uvAtlasTextures}>
    <div className={styles.uvActions}>
      <input ref={input} type="file" accept={STATIC_IMAGE_ACCEPT} multiple hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (!actions.disabled) void importImages(files, assets => {
            actions.add(tile, assets)
            onSelect(assets.at(-1)!.id)
          })
        }} />
      <DropdownButton label="Add texture…" appearance="desktop-menu" disabled={actions.disabled || busy}
        sections={[{ label: 'UV texture', items: [
          { kind: 'action', label: 'Create Texture', icon: <WelcomeIcon name="plus" size={15} />, onSelect: () => actions.create(tile, onSelect) },
          { kind: 'action', label: 'Asset Library…', icon: <WelcomeIcon name="assets" size={15} />, onSelect: () => setLibrary(open => !open) },
          { kind: 'action', label: 'Import Image…', icon: <WelcomeIcon name="folder" size={15} />, onSelect: () => input.current?.click() },
        ] }]} />
    </div>
    {library && <ModelTextureAssetLibrary assets={choices} disabled={actions.disabled || busy} onSelect={asset => {
      try {
        actions.add(tile, [asset])
        onSelect(asset.id)
        setError('')
        setLibrary(false)
      } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    }} />}
    {!!links.length && <ul className={styles.uvTextureList} aria-label="Textures on this tile">
      {links.map(link => {
        const asset = actions.assets.find(value => value.id === link.assetId)
        if (!asset) return null
        return <li key={link.assetId} className={styles.uvTextureRow}>
          <button type="button" className={styles.listButton} aria-pressed={activeId === asset.id}
            onClick={() => onSelect(asset.id)} onDoubleClick={() => edit(link, asset)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.repeat) { event.preventDefault(); event.stopPropagation(); edit(link, asset) } }}>
            {asset.name}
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
  </section>
}
