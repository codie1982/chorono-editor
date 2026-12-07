'use client'

import { useState } from 'react'
import type { useModelUvProjection } from './useModelUvProjection'
import type { UvRelaxGoal } from '@/lib/model3d/uv/unwrap/RelaxUvRegion'
import { ModelNumber } from '../ModelNumber'
import { ModelUvAction } from './ModelUvAction'
import styles from '../ModelTaskWorkspace.module.css'

/** Configure a one-shot UV Relax preview over the selected faces. The shared
 * UV preview owner commits the validated result in one draft history entry. */
export function ModelUvRelaxControls({ projection, disabled }: { projection: ReturnType<typeof useModelUvProjection>; disabled: boolean }) {
  const [goal, setGoal] = useState<UvRelaxGoal>('shape')
  const [strength, setStrength] = useState(1)
  const [iterations, setIterations] = useState(8)
  const [preserveBoundary, setPreserveBoundary] = useState(true)
  const [useDensity, setUseDensity] = useState(false)
  const [density, setDensity] = useState(512)
  const { relax } = projection
  const supportsDensity = goal !== 'angles'
  const locked = disabled || projection.blocked || !!projection.data
  const [width, height] = projection.frame.aspect ?? [1024, 1024]
  return <section className={styles.section} aria-label="UV Relax">
    <details>
      <summary className={styles.muted}>UV Relax</summary>
      <label className={styles.field}>Relax goal
        <select value={goal} disabled={locked} onChange={event => setGoal(event.target.value as UvRelaxGoal)}>
          <option value="shape">Shape and scale</option>
          <option value="angles">Angles</option>
          <option value="slim">Minimum stretch (SLIM)</option>
        </select>
      </label>
      <ModelNumber label="Relax strength" value={strength} min={.01} max={1} step={.05} disabled={locked} onChange={setStrength} />
      <ModelNumber label="Relax iterations" value={iterations} min={1} max={24} step={1} disabled={locked}
        onChange={value => setIterations(Math.round(value))} />
      <label className="flex items-center gap-2"><input type="checkbox" checked={preserveBoundary} disabled={locked}
        onChange={event => setPreserveBoundary(event.target.checked)} />Keep island boundaries</label>
      {supportsDensity && <label className="flex items-center gap-2"><input type="checkbox" checked={useDensity && relax.physical} disabled={locked || !relax.physical}
        onChange={event => setUseDensity(event.target.checked)} />Set target density</label>}
      {supportsDensity && useDensity && relax.physical && <>
        <ModelNumber label="Target density (px/m)" value={density} min={1} max={100000} step={1} disabled={locked} onChange={setDensity} />
        <p className={styles.muted}>{width} × {height} px</p>
      </>}
      {relax.error && <p role="alert">{relax.error}</p>}
      {relax.solving && <div role="status" className={styles.muted}>Relaxing UVs…</div>}
      {relax.result && <div role="status" className={styles.muted}>
        {relax.result.iterations} {relax.result.iterations === 1 ? 'iteration' : 'iterations'}
        {relax.result.limited && ' · Steps limited to preserve the UV layout'}
        {relax.result.density !== undefined && <> · {relax.result.density.toFixed(1)} px/m achieved</>}
      </div>}
      <div className={styles.uvActions}>
        {relax.result ? <>
          <ModelUvAction label="Apply Relax" icon="apply" hint="Commit the currently relaxed UVs." onClick={projection.apply} />
          <ModelUvAction label="Cancel Relax" icon="cancel" hint="Discard the relaxed UV preview." onClick={projection.cancel} />
        </> : relax.solving ? <ModelUvAction label="Stop Relax" icon="stop" hint="Stop the current relax solve." onClick={relax.stop} />
          : <ModelUvAction label="Preview Relax" icon="spark" hint="Preview relaxing the current UV selection."
            disabled={locked || !projection.selected.size}
            onClick={() => relax.preview({ goal, strength, iterations, preserveBoundary, density: useDensity && relax.physical && supportsDensity ? density : undefined })} />}
      </div>
    </details>
  </section>
}
