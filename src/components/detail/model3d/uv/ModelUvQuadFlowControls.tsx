'use client'

import { useState } from 'react'
import type { QuadFlowDirection, QuadFlowLength } from '@/lib/model3d/uv/quadFlow/planUvQuadFlow'
import type { useModelUvProjection } from './useModelUvProjection'
import { ModelUvAction } from './ModelUvAction'
import styles from '../ModelTaskWorkspace.module.css'

/** Choose the active quad and traversal within the existing face selection.
 * The atlas outlines the seed before the shared worker stages any changes. */
export function ModelUvQuadFlowControls({ projection, disabled }: {
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
}) {
  const { quadFlow } = projection
  const [length, setLength] = useState<QuadFlowLength>('even')
  const [direction, setDirection] = useState<QuadFlowDirection>('all')
  const locked = disabled || projection.blocked || !!projection.data
  return <section className={styles.section} aria-label="UV Quad Flow">
    <details onToggle={event => quadFlow.setVisible(event.currentTarget.open)}>
      <summary className={styles.muted}>Quad Flow</summary>
      <label className={styles.field}>Active quad
        <select value={quadFlow.activeFace ?? ''} disabled={locked || !quadFlow.quads.length}
          onChange={event => quadFlow.selectActiveFace(event.target.value)}>
          {!quadFlow.quads.length && <option value="">Select logical quads</option>}
          {quadFlow.quads.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      <label className={styles.field}>Flow direction
        <select value={direction} disabled={locked} onChange={event => setDirection(event.target.value as QuadFlowDirection)}>
          <option value="all">All directions</option>
          <option value="along">Along first edge</option>
          <option value="across">Across first edge</option>
        </select>
      </label>
      <label className={styles.field}>Edge length mode
        <select value={length} disabled={locked} onChange={event => setLength(event.target.value as QuadFlowLength)}>
          <option value="even">Even</option>
          <option value="length">Length</option>
          <option value="average">Edge-ring average</option>
        </select>
      </label>
      {quadFlow.error && <p role="alert">{quadFlow.error}</p>}
      {quadFlow.solving && <div role="status" className={styles.muted}>Propagating UVs…</div>}
      {quadFlow.result && <div role="status" className={styles.muted}>
        {quadFlow.result.faceCount} quads · Active {quadFlow.result.activeFace}
      </div>}
      <div className={styles.uvActions}>
        {quadFlow.result ? <>
          <ModelUvAction label="Apply Quad Flow" icon="apply" hint="Commit the propagated quad UVs." onClick={projection.apply} />
          <ModelUvAction label="Cancel Quad Flow" icon="cancel" hint="Discard the quad flow preview." onClick={projection.cancel} />
        </> : quadFlow.solving ? <ModelUvAction label="Stop Quad Flow" icon="stop" hint="Stop calculating quad flow." onClick={quadFlow.stop} />
          : <ModelUvAction label="Preview Quad Flow" icon="grid" hint="Preview propagating UVs from the active quad."
            disabled={locked || !quadFlow.activeFace || projection.selected.size < 2}
            onClick={() => quadFlow.activeFace && quadFlow.preview({ activeFace: quadFlow.activeFace, length, direction })} />}
      </div>
    </details>
  </section>
}
