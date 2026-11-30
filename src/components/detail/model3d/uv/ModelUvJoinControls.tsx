'use client'

import { useState } from 'react'
import type { UvWeldPlacement } from '@/lib/model3d/uv/join/uvWeld'
import type { UvStitchOptions } from '@/lib/model3d/uv/join/uvStitch'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvSelection } from './useModelUvSelection'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Configure corresponding edge alignment or explicit UV point ownership.
 * Preview and history are shared with the other UV operations. */
export function ModelUvJoinControls({ topology, selection, projection, disabled }: {
  topology: UvTopology
  selection: ReturnType<typeof useModelUvSelection>
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
}) {
  const [tool, setTool] = useState<'stitch' | 'weld'>('stitch')
  const [anchor, setAnchor] = useState<UvStitchOptions['anchor']>('first')
  const [align, setAlign] = useState(true), [scale, setScale] = useState(true)
  const [bias, setBias] = useState(0), [weld, setWeld] = useState(true)
  const [placement, setPlacement] = useState<UvWeldPlacement>('coincident')
  const [weight, setWeight] = useState(.5)
  const { join } = projection
  if (selection.mode !== 'edge' && selection.mode !== 'point') return null
  const selectedTool = selection.mode === 'point' ? 'weld' : tool
  const activeTool = join.pending?.kind ?? selectedTool
  const label = activeTool === 'stitch' ? 'Stitch' : 'Weld'
  const locked = disabled || projection.blocked || !!projection.data
  const ids = selection.atlas
  const [first, second] = topology.edges.get(ids[0])?.uses ?? []
  const mode = selection.mode
  return <section aria-label="UV Join" className={styles.section}>
    <details>
      <summary className={styles.muted}>Stitch and Weld</summary>
      {mode === 'edge' && <label className={styles.field}>Join tool
        <select value={tool} disabled={locked} onChange={event => setTool(event.target.value as typeof tool)}>
          <option value="stitch">Stitch</option><option value="weld">Weld</option>
        </select>
      </label>}
      {activeTool === 'stitch' ? <>
        <label className={styles.field}>Stitch reference side
          <select value={anchor} disabled={locked} onChange={event => setAnchor(event.target.value as typeof anchor)}>
            <option value="first">{first ? `First · ${first.faceId}` : 'First'}</option>
            <option value="second">{second ? `Second · ${second.faceId}` : 'Second'}</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={align} disabled={locked}
          onChange={event => setAlign(event.target.checked)} />Align UV islands</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={align && scale} disabled={locked || !align}
          onChange={event => setScale(event.target.checked)} />Scale UV islands</label>
        <ModelNumber label="Stitch bias" value={bias} min={0} max={1} step={.05} disabled={locked} onChange={setBias} />
        <label className="flex items-center gap-2"><input type="checkbox" checked={weld} disabled={locked}
          onChange={event => setWeld(event.target.checked)} />Weld stitched points</label>
      </> : <>
        <label className={styles.field}>Weld placement
          <select value={placement} disabled={locked} onChange={event => setPlacement(event.target.value as UvWeldPlacement)}>
            <option value="coincident">Coincident only</option>
            <option value="first">First point</option>
            <option value="last">Last point</option>
            <option value="weighted">Weighted</option>
          </select>
        </label>
        {placement === 'weighted' && <ModelNumber label="Weld bias" value={weight} min={0} max={1} step={.05}
          disabled={locked} onChange={setWeight} />}
      </>}
      {join.error && <p role="alert">{join.error}</p>}
      {join.solving && <p role="status" className={styles.muted}>Joining UVs…</p>}
      {join.pending && <p role="status" className={styles.muted}>
        {join.pending.solve.edgeCount} {join.pending.solve.edgeCount === 1 ? 'edge' : 'edges'}
        {' · '}{join.pending.solve.join?.groups.length ?? 0} welded points
      </p>}
      <div className={styles.uvActions}>
        {join.pending ? <>
          <button type="button" className={styles.primary} onClick={projection.apply}>Apply {label}</button>
          <button type="button" className={styles.listButton} onClick={projection.cancel}>Cancel {label}</button>
        </> : join.solving ? <button type="button" className={styles.listButton} onClick={join.stop}>Stop UV join</button>
          : <button type="button" className={styles.primary} disabled={locked || ids.length < (mode === 'point' ? 2 : 1)}
            onClick={() => selectedTool === 'stitch' ? join.stitch(ids, { anchor, align, scale, bias, weld })
              : join.weld({ mode, ids }, placement, weight)}>Preview {label}</button>}
      </div>
    </details>
  </section>
}
