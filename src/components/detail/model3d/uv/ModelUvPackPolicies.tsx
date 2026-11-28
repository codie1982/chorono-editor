'use client'

import { useState } from 'react'
import type { ModelUvChannel, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { BASE_UV_TILE, uvTileForPoints } from '@/lib/model3d/uv/uvTiles'
import { setUvPackPolicy, setUvPackTile, uvPackPolicyForFaces, uvPackPolicyIndex, type UvIslandPackPolicy, type UvPackingSource } from '@/lib/model3d/uv/pack/uvPackingSource'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

interface MetadataControls {
  readonly channel: ModelUvChannel
  readonly tiles: ReadonlyMap<number, UvPoint>
  readonly disabled: boolean
  onChange(value: UvPackingSource): void
}

/** Author tile dimensions separately from placement. Replacing a profile
 * affects future pixel-space calculations through the shared channel data. */
export function ModelUvPackTileControls({ channel, tiles, disabled, onChange }: MetadataControls) {
  const [tile, setTile] = useState(1002)
  const [size, setSize] = useState<UvPoint>([1024, 1024])
  const [error, setError] = useState<string>()
  return <details>
    <summary className={styles.muted}>UDIM tile dimensions</summary>
    <label className={styles.field}>Edit configured tile<select value={tiles.has(tile) ? tile : ''} disabled={disabled}
      onChange={event => {
        const id = Number(event.target.value)
        setTile(id || 1002); setSize(tiles.get(id) ?? [1024, 1024]); setError(undefined)
      }}>
      <option value="">Add a tile</option>
      {Array.from(tiles, ([id, [w, h]]) => <option key={id} value={id}>{id} · {w} × {h} px</option>)}
    </select></label>
    <ModelNumber label="UDIM number" value={tile} min={BASE_UV_TILE} step={1} disabled={disabled}
      onChange={value => { const next = Math.round(value); setTile(next); setSize(tiles.get(next) ?? size); setError(undefined) }} />
    <ModelNumber label="UDIM width (px)" value={size[0]} min={1} max={32768} step={1} disabled={disabled}
      onChange={value => setSize([Math.round(value), size[1]])} />
    <ModelNumber label="UDIM height (px)" value={size[1]} min={1} max={32768} step={1} disabled={disabled}
      onChange={value => setSize([size[0], Math.round(value)])} />
    <button type="button" className={styles.listButton} disabled={disabled} onClick={() => {
      try {
        // Once a second image is configured, retain the base image's size
        // across closing the UV workspace and reopening the project.
        const packing = tile !== BASE_UV_TILE && !channel.packing?.tiles[BASE_UV_TILE]
          ? setUvPackTile(channel.packing, BASE_UV_TILE, tiles.get(BASE_UV_TILE)!) : channel.packing
        onChange(setUvPackTile(packing, tile, size))
        setError(undefined)
      }
      catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    }}>Save tile dimensions</button>
    {error && <p role="alert">{error}</p>}
  </details>
}

/** Edit one island at a time. Persistent rules use its exact source face
 * membership; the inspector reports incompatible rules inherited by merges. */
export function ModelUvPackLockControls({ channel, tiles, topology, selected, disabled, onChange }: MetadataControls & {
  topology: UvTopology; selected: ReadonlySet<string>
}) {
  const [error, setError] = useState<string>()
  const islands = new Set(Array.from(selected, face => topology.faceIsland.get(face)).filter(Boolean))
  const island = islands.size === 1 ? islands.values().next().value : undefined
  const faces = island ? topology.islands.get(island) : undefined
  const sourceTile = faces && uvTileForPoints(faces.flatMap(face => topology.faces.get(face)!.corners.map(corner => corner.uv)))
  let policy: UvIslandPackPolicy | undefined, conflict: string | undefined
  if (faces) {
    try { policy = uvPackPolicyForFaces(uvPackPolicyIndex(channel.packing), faces) }
    catch (failure) { conflict = failure instanceof Error ? failure.message : String(failure) }
  }
  /** One authored command replaces the selected faces' pack policy. */
  const apply = (next: UvIslandPackPolicy) => {
    if (!faces) return
    try { onChange(setUvPackPolicy(channel.packing, faces, next)); setError(undefined) }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  return <details>
    <summary className={styles.muted}>Island pack locks</summary>
    {!faces && <p className={styles.muted}>Select one UV island to edit its pack locks.</p>}
    {faces && <p className={styles.muted}>{island} · {sourceTile === undefined ? 'Crosses a tile boundary' : `Tile ${sourceTile}`}</p>}
    {policy && <>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!policy.position} disabled={disabled}
        onChange={event => apply({ ...policy, position: event.target.checked ? true : undefined })} />Lock island position</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!policy.rotation} disabled={disabled}
        onChange={event => apply({ ...policy, rotation: event.target.checked ? true : undefined })} />Lock island rotation</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!policy.scale} disabled={disabled}
        onChange={event => apply({ ...policy, scale: event.target.checked ? true : undefined })} />Lock island scale</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={policy.tile !== undefined}
        disabled={disabled || (policy.tile === undefined && (sourceTile === undefined || !tiles.has(sourceTile)))}
        onChange={event => apply({ ...policy, tile: event.target.checked ? sourceTile : undefined })} />Lock island tile</label>
      {policy.tile !== undefined && <p className={styles.muted}>Locked to tile {policy.tile}</p>}
      <label className={styles.field}>Allowed island tiles<select multiple size={Math.min(5, Math.max(2, tiles.size))}
        value={(policy.allowed ?? []).map(String)} disabled={disabled} onChange={event => {
          const ids = Array.from(event.target.selectedOptions, option => Number(option.value))
          apply({ ...policy, allowed: ids.length ? ids : undefined })
        }}>
        {Array.from(tiles.keys(), id => <option key={id} value={id}>{id}</option>)}
      </select></label>
      <p className={styles.muted}>An empty list allows all configured tiles.</p>
    </>}
    {faces && <button type="button" className={styles.listButton} disabled={disabled} onClick={() => apply({})}>Clear island pack locks</button>}
    {(conflict || error) && <p role="alert">{conflict ?? error}</p>}
  </details>
}
