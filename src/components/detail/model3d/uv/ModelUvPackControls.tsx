'use client'

import { useState } from 'react'
import type { PackRect } from '@/lib/model3d/uv/pack/uvPackGeometry'
import type { UvPackOptions } from '@/lib/model3d/uv/pack/planUvPack'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'
import type { useModelUvProjection } from './useModelUvProjection'

/** Pack controls share the active channel's pixel dimensions and the draft's
 * exclusive preview owner. A fresh search never writes source coordinates. */
export function ModelUvPackControls({ projection, disabled }: { projection: ReturnType<typeof useModelUvProjection>; disabled: boolean }) {
  const [profile, setProfile] = useState<UvPackOptions['profile']>('contour')
  const [rotate, setRotate] = useState(true)
  const [allowHoles, setAllowHoles] = useState(false)
  const [gap, setGap] = useState(8)
  const [border, setBorder] = useState(4)
  const [rasterCell, setRasterCell] = useState(16)
  const [customRegion, setCustomRegion] = useState(false)
  const [region, setRegion] = useState<PackRect>([.125, .125, .875, .875])
  const [useReserved, setUseReserved] = useState(false)
  const [reserved, setReserved] = useState<PackRect>([.375, .375, .625, .625])
  const [width, height] = projection.frame.aspect ?? [1024, 1024]
  const { pack } = projection
  const locked = disabled || projection.blocked || !!projection.data
  return <section className={styles.section} aria-label="Pack UV Islands">
    <details>
      <summary className={styles.muted}>Pack UV Islands</summary>
      <label className={styles.field}>Pack profile<select value={profile} disabled={locked}
        onChange={event => setProfile(event.target.value as UvPackOptions['profile'])}>
        <option value="contour">Contour</option><option value="rectangle">Bounding rectangles</option>
      </select></label>
      <ModelNumber label="Pack texture width" value={width} min={1} max={32768} step={1} disabled={locked}
        onChange={next => projection.onFrame({ ...projection.frame, aspect: [Math.round(next), height] })} />
      <ModelNumber label="Pack texture height" value={height} min={1} max={32768} step={1} disabled={locked}
        onChange={next => projection.onFrame({ ...projection.frame, aspect: [width, Math.round(next)] })} />
      <ModelNumber label="Island gap (px)" value={gap} min={0} max={32768} step={1} disabled={locked} onChange={setGap} />
      <ModelNumber label="Border margin (px)" value={border} min={0} max={32768} step={1} disabled={locked} onChange={setBorder} />
      <label className="flex items-center gap-2"><input type="checkbox" checked={rotate} disabled={locked}
        onChange={event => setRotate(event.target.checked)} />Allow quarter turns</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={allowHoles && profile === 'contour'} disabled={locked || profile === 'rectangle'}
        onChange={event => setAllowHoles(event.target.checked)} />Allow placement inside holes</label>
      <p className={styles.muted}>Texel density is preserved. {projection.selected.size ? 'Packs the islands touched by the selection.' : 'Packs all movable islands.'}</p>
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
            region: customRegion ? region : undefined, reserved: useReserved ? [reserved] : undefined })}>Preview pack</button>}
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
