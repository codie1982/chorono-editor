'use client'

import { useId, useState } from 'react'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import { BASE_UV_TILE } from '@/lib/model3d/uv/uvTiles'
import { ModelUvAtlasTextures, type UvTextureActions } from './ModelUvAtlasTextures'
import styles from '../ModelTaskWorkspace.module.css'

/** Expose the active mesh's UV image links from Texture Edit. The same
 * link controls in UV Layout and here publish through the 3D scene draft. */
export function ModelUvLinkedTextures({ channel, channels, actions, viewTile, onViewTile, onChannel }: {
  channel: ModelUvChannel
  channels: readonly ModelUvChannel[]
  actions: UvTextureActions
  viewTile: number
  onViewTile(tile: number): void
  onChannel(id: string): void
}) {
  const id = useId()
  const [activeId, setActiveId] = useState<string>()
  const images = channel.textures ?? []
  const tiles = Array.from(new Set([BASE_UV_TILE, ...images.map(image => image.tile),
    ...Object.keys(channel.packing?.tiles ?? {}).map(Number)])).sort((a, b) => a - b)
  const tile = tiles.includes(viewTile) ? viewTile : BASE_UV_TILE
  return <div className={styles.section}>
    <h3>UV-linked textures</h3>
    <label className={styles.field}>Atlas UV channel
      <select value={channel.id} onChange={event => onChannel(event.target.value)}>
        {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
      </select>
    </label>
    <label className={styles.field}>Atlas tile
      <select value={tile} onChange={event => onViewTile(Number(event.target.value))}>
        {tiles.map(id => <option key={id} value={id}>{id}</option>)}
      </select>
    </label>
    <ModelUvAtlasTextures key={tile} id={id} tile={tile} links={images.filter(image => image.tile === tile)}
      activeId={activeId} actions={actions} onSelect={setActiveId} />
  </div>
}
