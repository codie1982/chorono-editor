'use client'

import { useEffect, useId, useRef } from 'react'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import { BASE_UV_TILE } from '@/lib/model3d/uv/uvTiles'
import { ModelUvAtlasTextures, type UvTextureActions } from './ModelUvAtlasTextures'
import styles from '../ModelTaskWorkspace.module.css'

export type UvTextureDestination = MaterialTexturePortId | 'reference'

/** Show the chosen tile's atlas references and material inputs together.
 * The selected destination affects new links, and leaves existing links visible. */
export function ModelUvLinkedTextures({ channel, actions, tile, onTile, assignment, slots, onSlot, destination, onDestination,
  canAssign, showTexture, onShowTexture, focusRequest, onOpenPreview, compact = false }: {
  channel: ModelUvChannel
  actions: UvTextureActions
  tile: number
  onTile(tile: number): void
  assignment?: string
  slots: readonly { id: string; name: string }[]
  onSlot(id: string): void
  destination: UvTextureDestination
  onDestination(next: UvTextureDestination): void
  canAssign: boolean
  showTexture: boolean
  onShowTexture(show: boolean): void
  focusRequest?: object
  onOpenPreview(): void
  compact?: boolean
}) {
  const id = useId(), heading = useRef<HTMLHeadingElement>(null)
  const links = channel.textures ?? []
  const tiles = Array.from(new Set([BASE_UV_TILE, ...links.map(image => image.tile),
    ...Object.keys(channel.packing?.tiles ?? {}).map(Number)])).sort((a, b) => a - b)
  useEffect(() => { if (focusRequest && heading.current?.getClientRects().length) heading.current.focus() }, [focusRequest])
  return <section className={styles.section} aria-label="Textures">
    {!compact && <h3 ref={heading} tabIndex={-1}>Textures</h3>}
    {!compact && tiles.length > 1 && <label className={styles.field}>Atlas tile
      <select value={tile} onChange={event => onTile(Number(event.target.value))}>
        {tiles.map(id => <option key={id} value={id}>{id}</option>)}
      </select>
    </label>}
    <label className={styles.field}>Material slot
      <select value={assignment ?? ''} disabled={!slots.length || actions.disabled} onChange={event => onSlot(event.target.value)}>
        {!slots.length && <option value="">No material slot</option>}
        {slots.map(slot => <option key={slot.id} value={slot.id}>{slot.name}</option>)}
      </select>
    </label>
    <label className={styles.field}>Add texture to
      <select value={destination} disabled={actions.disabled} onChange={event => onDestination(event.target.value as UvTextureDestination)}>
        {MODEL_TEXTURE_INPUTS.map(([port, name, space]) =>
          <option key={port} value={port} disabled={!canAssign}>{name} · {space === 'srgb' ? 'sRGB' : 'Linear'}</option>)}
        <option value="reference">Atlas Reference</option>
      </select>
    </label>
    {!canAssign && <p className={styles.muted}>{tile !== BASE_UV_TILE
      ? 'Material input images use tile 1001. You can add an Atlas Reference on this tile.'
      : 'To add a material input, select a slot using this UV channel.'}</p>}
    {!compact && <label className={styles.field}><input type="checkbox" checked={showTexture}
      onChange={event => onShowTexture(event.target.checked)} /> Show texture in UV Layout</label>}
    <ModelUvAtlasTextures key={`${actions.scope}:${tile}:${assignment}:${destination}`} id={id} tile={tile}
      links={links.filter(link => link.tile === tile)} actions={actions} showImages={!compact} />
    {!compact && <button type="button" className={styles.listButton} onClick={onOpenPreview}>Open Texture Preview</button>}
  </section>
}
