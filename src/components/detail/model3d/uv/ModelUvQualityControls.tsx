'use client'

import { useState } from 'react'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvQuality } from './useModelUvQuality'
import type { useModelUvSelection } from './useModelUvSelection'
import type { UvQualityLayer } from './uvQualityColors'
import { BASE_UV_TILE } from '@/lib/model3d/uv/uvTiles'
import { ModelUvQualityReport } from './ModelUvQualityReport'
import { ModelNumber } from '../ModelNumber'
import { ModelUvAction } from './ModelUvAction'
import styles from '../ModelTaskWorkspace.module.css'

/** Inspect the active UV channel and stage physical density changes with the
 * same apply/cancel boundary as the other UV tools. */
export function ModelUvQualityControls({ projection, quality, selection, layer, onLayer, disabled }: {
  projection: ReturnType<typeof useModelUvProjection>
  quality: ReturnType<typeof useModelUvQuality>
  selection: ReturnType<typeof useModelUvSelection>
  layer: UvQualityLayer
  onLayer(layer: UvQualityLayer): void
  disabled: boolean
}) {
  const [limit, setLimit] = useState(2), [target, setTarget] = useState(512)
  const [compare, setCompare] = useState(false)
  const [weight, setWeight] = useState<'area' | 'island'>('area')
  const { density, frame } = projection, { state } = quality
  const [w, h] = frame.aspect ?? [1024, 1024]
  const explicitBase = quality.packing?.tiles[BASE_UV_TILE]
  const locked = disabled || projection.blocked || !!projection.data
  const islands = selection.mode === 'island' ? selection.atlas : []
  return <section aria-label="UV Quality" className={styles.section}>
    <details>
      <summary className={styles.muted}>UV Quality</summary>
      <div className={styles.uvActions}>
        <ModelNumber label="Measure texture width" value={explicitBase?.[0] ?? w} min={1} max={32768} step={1} disabled={locked || !!explicitBase}
          onChange={value => projection.onFrame({ ...frame, aspect: [Math.round(value), h] })} />
        <ModelNumber label="Measure texture height" value={explicitBase?.[1] ?? h} min={1} max={32768} step={1} disabled={locked || !!explicitBase}
          onChange={value => projection.onFrame({ ...frame, aspect: [w, Math.round(value)] })} />
      </div>
      {Object.keys(quality.packing?.tiles ?? {}).some(tile => Number(tile) !== BASE_UV_TILE) &&
        <p className={styles.muted}>Measurements use each configured UDIM tile’s resolution.</p>}
      <ModelNumber label="Anisotropy limit" value={limit} min={1} max={100} step={.1} disabled={disabled || state?.pending}
        onChange={value => { quality.clear(); setLimit(value) }} />
      <ModelNumber label="UV target density (px/m)" value={target} min={.1} max={1000000} step={1} disabled={locked || !density.physical}
        onChange={value => { if (compare) quality.clear(); setTarget(value) }} />
      <label className="flex items-center gap-2"><input type="checkbox" checked={compare && density.physical} disabled={disabled || state?.pending || !density.physical}
        onChange={event => { quality.clear(); setCompare(event.target.checked) }} />Compare to density target</label>
      {state?.pending ? <>
        <div role="status" className={styles.muted}>Measuring UVs…</div>
        <ModelUvAction label="Stop analysis" icon="stop" hint="Cancel the current UV quality analysis." onClick={quality.clear} />
      </> : <ModelUvAction label="Analyze UVs" icon="search" hint="Measure UV stretch and texel density." disabled={disabled}
        onClick={() => quality.analyze(limit, compare && density.physical ? target : undefined)} />}
      {state?.error && <p role="alert">{state.error}</p>}
      {state?.report && <ModelUvQualityReport report={state.report} layer={layer} onLayer={onLayer} selectFaces={selection.selectFaces} />}

      <label className={styles.field}>Equalize weights
        <select value={weight} disabled={locked || !density.physical} onChange={event => setWeight(event.target.value as typeof weight)}>
          <option value="area">Surface area</option><option value="island">Equal per island</option>
        </select>
      </label>
      {!density.physical && <p className={styles.muted}>Calibrate the instance in World dimensions to edit px/m.</p>}
      {density.physical && !islands.length && <p className={styles.muted}>Select UV islands to change density.</p>}
      {density.solving && <div role="status" className={styles.muted}>Preparing density edit…</div>}
      {density.error && <p role="alert">{density.error}</p>}
      {density.result && <div className="max-h-40 overflow-auto" aria-label="Density preview values">
        {density.result.islands.map(island => <p key={island.id} className={styles.muted}>
          {island.id} · {island.before.toFixed(2)} → {island.after.toFixed(2)} px/m{island.locked && ' · locked'}
        </p>)}
      </div>}
      <div className={styles.uvActions}>
        {density.result ? <>
          <ModelUvAction label="Apply density" icon="apply" hint="Commit the previewed density changes." onClick={projection.apply} />
          <ModelUvAction label="Cancel density" icon="cancel" hint="Discard the density preview." onClick={projection.cancel} />
        </> : density.solving ? <ModelUvAction label="Stop density edit" icon="stop" hint="Stop recalculating island density." onClick={density.stop} />
          : <>
            <ModelUvAction label="Preview target density" icon="fit" hint="Preview island scale at the specified texel density."
              disabled={locked || !density.physical || !islands.length} onClick={() => density.preview(islands, { kind: 'target', target })} />
            <ModelUvAction label="Preview equalize density" icon="layers" hint="Preview matching texel density across selected islands."
              disabled={locked || !density.physical || islands.length < 2} onClick={() => density.preview(islands, { kind: 'equalize', weight })} />
          </>}
      </div>
    </details>
  </section>
}
