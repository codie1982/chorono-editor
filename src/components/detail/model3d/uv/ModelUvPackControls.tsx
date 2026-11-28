'use client'

import { useState } from 'react'
import type { PackRect } from '@/lib/model3d/uv/pack/uvPackGeometry'
import type { UvPackOptions } from '@/lib/model3d/uv/pack/planUvPack'
import { MAX_UV_PACK_FOOTPRINT_SCALE, MAX_UV_PACK_MIP, type UvPackMipSettings } from '@/lib/model3d/uv/pack/uvPackClearance'
import type { ModelUvChannel, ModelUvEdit } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { uvPackTiles, type UvPackingSource } from '@/lib/model3d/uv/pack/uvPackingSource'
import { ModelUvPackLockControls, ModelUvPackTileControls } from './ModelUvPackPolicies'
import { ModelUvPackGroups } from './ModelUvPackGroups'
import { BASE_UV_TILE } from '@/lib/model3d/uv/uvTiles'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'
import type { useModelUvProjection } from './useModelUvProjection'

/** Pack controls share the active channel's pixel dimensions and the draft's
 * exclusive preview owner. A fresh search never writes source coordinates. */
export function ModelUvPackControls({ projection, channel, topology, disabled, onEdit }: {
  projection: ReturnType<typeof useModelUvProjection>; channel: ModelUvChannel; topology: UvTopology; disabled: boolean
  onEdit(edit: ModelUvEdit): void
}) {
  const [profile, setProfile] = useState<UvPackOptions['profile']>('contour')
  const [rotate, setRotate] = useState(true)
  const [allowHoles, setAllowHoles] = useState(false)
  const [gap, setGap] = useState(8)
  const [border, setBorder] = useState(4)
  const [filter, setFilter] = useState<'manual' | UvPackMipSettings['filter']>('manual')
  const [mipLevel, setMipLevel] = useState(0)
  const [footprintScale, setFootprintScale] = useState(1)
  const [rasterCell, setRasterCell] = useState(16)
  const [scalePercent, setScalePercent] = useState(100)
  const [target, setTarget] = useState<number>()
  const [customRegion, setCustomRegion] = useState(false)
  const [region, setRegion] = useState<PackRect>([.125, .125, .875, .875])
  const [useReserved, setUseReserved] = useState(false)
  const [reserved, setReserved] = useState<PackRect>([.375, .375, .625, .625])
  const [width, height] = projection.frame.aspect ?? [1024, 1024]
  const { pack } = projection
  const locked = disabled || projection.blocked || !!projection.data
  const tiles = uvPackTiles(channel.packing, [width, height])
  const explicitBase = channel.packing?.tiles[BASE_UV_TILE]
  const destination = target !== undefined && tiles.has(target) ? target : undefined
  const onPacking = (value: UvPackingSource) => onEdit({ kind: 'packing', channelId: channel.id, value })
  return <section className={styles.section} aria-label="Pack UV Islands">
    <details>
      <summary className={styles.muted}>Pack UV Islands</summary>
      <label className={styles.field}>Pack profile<select value={profile} disabled={locked}
        onChange={event => setProfile(event.target.value as UvPackOptions['profile'])}>
        <option value="contour">Contour</option><option value="rectangle">Bounding rectangles</option>
      </select></label>
      <ModelNumber label="Pack texture width" value={explicitBase?.[0] ?? width} min={1} max={32768} step={1} disabled={locked || !!explicitBase}
        onChange={next => projection.onFrame({ ...projection.frame, aspect: [Math.round(next), height] })} />
      <ModelNumber label="Pack texture height" value={explicitBase?.[1] ?? height} min={1} max={32768} step={1} disabled={locked || !!explicitBase}
        onChange={next => projection.onFrame({ ...projection.frame, aspect: [width, Math.round(next)] })} />
      <ModelNumber label="Island gap (px)" value={gap} min={0} max={32768} step={1} disabled={locked} onChange={setGap} />
      <ModelNumber label="Border margin (px)" value={border} min={0} max={32768} step={1} disabled={locked} onChange={setBorder} />
      <details>
        <summary className={styles.muted}>Mip clearance</summary>
        <label className={styles.field}>Mip filter<select value={filter} disabled={locked}
          onChange={event => setFilter(event.target.value as typeof filter)}>
          <option value="manual">Manual spacing</option>
          <option value="bilinear">Bilinear</option>
          <option value="trilinear">Trilinear</option>
        </select></label>
        {filter !== 'manual' && <>
          <ModelNumber label="Target mip level" value={mipLevel} min={0} max={MAX_UV_PACK_MIP} step={1} disabled={locked}
            onChange={value => setMipLevel(Math.round(value))} />
          <ModelNumber label="Filter footprint scale" value={footprintScale} min={1} max={MAX_UV_PACK_FOOTPRINT_SCALE} step={.25}
            disabled={locked} onChange={setFootprintScale} />
          <p className={styles.muted}>Trilinear includes the next mip level. Increase the footprint scale for wider filters.</p>
        </>}
      </details>
      <label className="flex items-center gap-2"><input type="checkbox" checked={rotate} disabled={locked}
        onChange={event => setRotate(event.target.checked)} />Allow quarter turns</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={allowHoles && profile === 'contour'} disabled={locked || profile === 'rectangle'}
        onChange={event => setAllowHoles(event.target.checked)} />Allow placement inside holes</label>
      <p className={styles.muted}>{scalePercent === 100 ? 'Texel density is preserved.' : `Unlocked islands use ${scalePercent}% of their current texel density.`} {projection.selected.size ? 'Packs the islands touched by the selection.' : 'Packs all movable islands.'}</p>
      {tiles.size > 1 && <label className={styles.field}>Pack destination<select value={destination ?? ''} disabled={locked}
        onChange={event => setTarget(event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">All configured tiles</option>
        {Array.from(tiles, ([id, [w, h]]) => <option key={id} value={id}>{id} · {w} × {h} px</option>)}
      </select></label>}
      <ModelUvPackTileControls channel={channel} tiles={tiles} disabled={locked} onChange={onPacking} />
      <ModelUvPackLockControls channel={channel} tiles={tiles} topology={topology} selected={projection.selected} disabled={locked} onChange={onPacking} />
      <ModelUvPackGroups channel={channel} topology={topology} projection={projection} disabled={locked} onChange={onPacking} />
      <details>
        <summary className={styles.muted}>Region and search</summary>
        <label className="flex items-center gap-2"><input type="checkbox" checked={customRegion} disabled={locked}
          onChange={event => setCustomRegion(event.target.checked)} />Pack into a custom region</label>
        {customRegion && <PackRegionFields prefix="Pack region" rect={region} setRect={setRegion} disabled={locked} />}
        <label className="flex items-center gap-2"><input type="checkbox" checked={useReserved} disabled={locked}
          onChange={event => setUseReserved(event.target.checked)} />Reserve an atlas region</label>
        {useReserved && <PackRegionFields prefix="Reserved region" rect={reserved} setRect={setReserved} disabled={locked} />}
        <ModelNumber label="Raster cell (px)" value={rasterCell} min={1} max={512} step={1} disabled={locked}
          onChange={value => setRasterCell(Math.round(value))} />
        <ModelNumber label="Scale unlocked islands (%)" value={scalePercent} min={1} max={400} step={1} disabled={locked} onChange={setScalePercent} />
      </details>
      {pack.error && <p role="alert">{pack.error}</p>}
      {pack.solving && <p role="status" className={styles.muted}>Packing UV islands…</p>}
      {pack.result && <>
        <p role="status">{pack.result.placements.length} {pack.result.placements.length === 1 ? 'island' : 'islands'} packed</p>
        <dl className={styles.facts} aria-label="Pack validation">
          <dt>Nearest gap</dt><dd>{pack.result.minimumGap ? `${pack.result.minimumGap.pixels.toFixed(3)} px` : 'No neighboring island'}</dd>
          <dt>Border clearance</dt><dd>{pack.result.edgeClearance.toFixed(3)} px</dd>
          <dt>Packed area</dt><dd>{(100 * pack.result.placedCoverage).toFixed(2)}%</dd>
          <dt>Placement trials</dt><dd>{pack.result.attempts.toLocaleString()}</dd>
        </dl>
        {pack.result.minimumGap && <p className={styles.muted}>{pack.result.minimumGap.islands.join(' / ')}</p>}
        {pack.result.tiles.some(tile => tile.mip) && <ul aria-label="Mip clearance by tile" className={styles.muted}>
          {pack.result.tiles.map(({ tile, mip, gap, border }) => mip && <li key={tile}>
            {tile} · {mip.filter} mip {mip.sampledLevel} ({mip.dimensions.join(' × ')} px) · {gap} px gap · {border} px border
          </li>)}
        </ul>}
        {!!pack.result.unavailable?.length && <ul aria-label="Unavailable pack tiles" className={styles.muted}>
          {pack.result.unavailable.map(({ tile, border }) => <li key={tile}>{tile} · no interior after {border} px border</li>)}
        </ul>}
        {!!pack.result.groups?.length && <ul className={styles.muted} aria-label="Packed groups">
          {pack.result.groups.map(({ id, kind, members, tile }) => <li key={id}>
            {kind === 'rigid' ? 'Rigid' : 'Stack'} group · {members.join(' / ')} · tile {tile}
          </li>)}
        </ul>}
        {(pack.result.tiles.length > 1 || pack.result.transfers.length > 0) && <ul className={styles.muted} aria-label="Packed tiles">
          {pack.result.tiles.map(({ tile, resolution: [w, h], count, edgeClearance }) => <li key={tile}>
            {tile} · {w} × {h} px · {count} {count === 1 ? 'island' : 'islands'} · {edgeClearance.toFixed(3)} px border
          </li>)}
          {pack.result.transfers.map(({ id, from, to, scale }) => <li key={id}>
            {id} · {from === to ? `Tile ${to}` : `${from} → ${to}`} · {(scale * 100).toFixed(1)}% texel density
          </li>)}
        </ul>}
        {!!pack.result.protected.length && <details>
          <summary className={styles.muted}>{pack.result.protected.length} protected</summary>
          <ul className={styles.muted}>{pack.result.protected.map(({ id, reason }) => <li key={id}>{id} · {reason}</li>)}</ul>
        </details>}
      </>}
      <div className={styles.uvActions}>
        {pack.result ? <>
          <button type="button" className={styles.primary} onClick={projection.apply}>Apply pack</button>
          <button type="button" className={styles.listButton} onClick={projection.cancel}>Cancel pack</button>
        </> : pack.solving ? <button type="button" className={styles.listButton} onClick={pack.stop}>Stop pack search</button>
          : <button type="button" className={styles.primary} disabled={locked} onClick={() => pack.preview({ profile, rotate,
            allowHoles: profile === 'contour' && allowHoles, gap, border, rasterCell,
            mip: filter === 'manual' ? undefined : { filter, level: mipLevel, footprintScale },
            region: customRegion ? region : undefined, reserved: useReserved ? [reserved] : undefined,
            targetTiles: destination === undefined ? undefined : [destination], scale: scalePercent / 100 })}>Preview pack</button>}
      </div>
    </details>
  </section>
}

/** Edit one normalized rectangle. The worker checks extent and containment. */
function PackRegionFields({ prefix, rect, setRect, disabled }: {
  prefix: string; rect: PackRect; setRect(rect: PackRect): void; disabled: boolean
}) {
  const labels = ['min U', 'min V', 'max U', 'max V']
  return <>{labels.map((label, index) => <ModelNumber key={label} label={`${prefix} ${label}`} value={rect[index]} min={0} max={1}
    step={.01} disabled={disabled} onChange={value => {
      const next: [number, number, number, number] = [...rect]
      next[index] = value
      setRect(next)
    }} />)}</>
}
