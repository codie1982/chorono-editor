'use client'

import { useState } from 'react'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { MAX_UV_BRUSH_RADIUS, type UvBrushFalloff } from '@/lib/model3d/uv/unwrap/uvBrushStroke'
import type { UvBrushSettings } from '@/lib/model3d/uv/unwrap/planUvBrush'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'
import type { useModelUvProjection } from './useModelUvProjection'

/** Arm the atlas brush and confirm its isolated proposal. A numeric dab gives
 * keyboard users the same worker, scope, falloff and undo contract. */
export function ModelUvBrushControls({ projection, disabled }: { projection: ReturnType<typeof useModelUvProjection>; disabled: boolean }) {
  const [center, setCenter] = useState<UvPoint>([.5, .5])
  const { brush } = projection
  const { settings, enabled } = brush
  const locked = disabled || projection.blocked || !!projection.data
  const change = (patch: Partial<UvBrushSettings>) => brush.setSettings({ ...settings, ...patch })
  return <section className={styles.section} aria-label="UV Brush">
    <details>
      <summary className={styles.muted}>UV Brush</summary>
      <button type="button" className={styles.listButton} aria-pressed={enabled} disabled={locked}
        onClick={() => brush.setEnabled(!enabled)}>Brush on atlas</button>
      {enabled && <>
        <label className={styles.field}>Brush mode<select value={settings.mode} disabled={locked}
          onChange={event => change({ mode: event.target.value as UvBrushSettings['mode'] })}>
          <option value="relax">Relax</option><option value="unfold">Unfold</option>
        </select></label>
        <ModelNumber label="Brush radius (px)" value={settings.radius} min={1} max={MAX_UV_BRUSH_RADIUS} step={1}
          disabled={locked} onChange={radius => change({ radius })} />
        <ModelNumber label="Brush strength" value={settings.strength} min={.01} max={1} step={.05}
          disabled={locked} onChange={strength => change({ strength })} />
        <label className={styles.field}>Brush falloff<select value={settings.falloff} disabled={locked}
          onChange={event => change({ falloff: event.target.value as UvBrushFalloff })}>
          <option value="smooth">Smooth</option><option value="linear">Linear</option>
        </select></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.preserveBoundary} disabled={locked}
          onChange={event => change({ preserveBoundary: event.target.checked })} />Keep brush island boundaries</label>
        <p className={styles.muted}>Start on a face and drag across the atlas. Release to preview.</p>
        <details>
          <summary className={styles.muted}>Numeric dab</summary>
          <ModelNumber label="Brush center U" value={center[0]} min={0} max={1} step={.01} disabled={locked}
            onChange={u => setCenter([u, center[1]])} />
          <ModelNumber label="Brush center V" value={center[1]} min={0} max={1} step={.01} disabled={locked}
            onChange={v => setCenter([center[0], v])} />
          <button type="button" className={styles.listButton} disabled={!brush.canDraw}
            onClick={() => brush.preview([center])}>Preview dab</button>
        </details>
      </>}
      {brush.error && <p role="alert">{brush.error}</p>}
      {brush.solving && <p role="status" className={styles.muted}>Solving brush stroke…</p>}
      {brush.result && <p role="status" className={styles.muted}>
        {brush.result.pointCount} {brush.result.pointCount === 1 ? 'point' : 'points'} on {brush.result.island}
        {brush.result.limited && ' · Steps limited to preserve the UV layout'}
      </p>}
      <div className={styles.uvActions}>
        {brush.result && <>
          <button type="button" className={styles.primary} onClick={projection.apply}>Apply brush stroke</button>
          <button type="button" className={styles.listButton} onClick={projection.cancel}>Cancel brush stroke</button>
        </>}
        {brush.solving && <button type="button" className={styles.listButton} onClick={brush.stop}>Stop brush solve</button>}
      </div>
    </details>
  </section>
}
