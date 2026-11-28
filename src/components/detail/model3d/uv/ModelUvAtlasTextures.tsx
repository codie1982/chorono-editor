'use client'

import { useEffect, useRef, useState } from 'react'
import type { Asset } from '@/lib/asset/types'
import type { ModelUvTextureLink } from '@/lib/model3d/uv/uvTextureAssets'
import { ImageHandler } from '@/lib/import/handlers/asset/ImageHandler'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import type { ImportResult } from '@/lib/import/types'
import styles from '../ModelTaskWorkspace.module.css'

export interface UvTextureActions {
  readonly scope: string
  readonly disabled: boolean
  readonly assets: readonly Asset[]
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
  const job = useRef<AbortController>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => job.current?.abort(), [])
  const choices = actions.assets.filter(asset => asset.type === 'image' && !links.some(link => link.assetId === asset.id))

  /** Import static image files using the existing metadata and source leases. */
  const importFiles = async (files: readonly File[]) => {
    if (job.current || actions.disabled || !files.length) return
    const controller = new AbortController(), results: ImportResult[] = []
    job.current = controller
    setBusy(true); setError('')
    try {
      const importer = new ImageHandler()
      for (const file of files) {
        if (file.type && !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(file.type))
          throw new Error(`Choose a PNG, JPEG, WebP or AVIF image for ${file.name}.`)
        results.push(await importer.handle(file, undefined, undefined, { signal: controller.signal }))
      }
      if (controller.signal.aborted) return
      const assets = results.flatMap(result => result.assets)
      actions.add(tile, assets)
      onSelect(assets.at(-1)!.id)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      results.forEach(releaseImportSources)
      job.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const edit = (link: ModelUvTextureLink, asset: Asset) => {
    if (actions.disabled || busy) return
    onSelect(asset.id)
    actions.open(link, asset, onSelect)
  }
  return <section id={id} aria-label="UV textures" className={styles.uvAtlasTextures}>
    <div className={styles.uvActions}>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/avif" multiple hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void importFiles(files)
        }} />
      <button type="button" className={styles.listButton} disabled={actions.disabled || busy} onClick={() => input.current?.click()}>Add texture…</button>
      {!!choices.length && <select aria-label="Add project texture" className={styles.listButton} value="" disabled={actions.disabled || busy}
        onChange={event => {
          const asset = choices.find(choice => choice.id === event.target.value)
          if (!asset) return
          try { actions.add(tile, [asset]); onSelect(asset.id); setError('') }
          catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
        }}>
        <option value="" disabled>Use project image…</option>
        {choices.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select>}
    </div>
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
          <button type="button" className={styles.listButton} aria-label={`Edit ${asset.name}`} disabled={actions.disabled || busy}
            onClick={() => edit(link, asset)}>Edit</button>
          <button type="button" className={styles.listButton} aria-label={`Remove ${asset.name} from UV tile`} disabled={actions.disabled || busy}
            onClick={() => actions.remove(link)}>Remove</button>
        </li>
      })}
    </ul>}
    {busy && <p role="status">Importing textures…</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
