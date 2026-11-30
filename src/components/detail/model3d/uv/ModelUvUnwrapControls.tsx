'use client'

import { useMemo, useState } from 'react'
import type { ModelUvChannel, ModelUvEdit, UvPin } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvSelection } from './useModelUvSelection'
import { ModelNumber } from '../ModelNumber'
import { ModelUvLivePinInput } from './ModelUvLivePinInput'
import styles from '../ModelTaskWorkspace.module.css'

/** Author exact or weighted targets for selected UV copies and run the selected unwrap
 * job in the same private preview lifecycle as the projection controls. */
export function ModelUvUnwrapControls({ topology, channel, selection, projection, disabled, onEdit }: {
  topology: UvTopology
  channel: ModelUvChannel
  selection: ReturnType<typeof useModelUvSelection>
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
  onEdit(edit: ModelUvEdit): void
}) {
  const [soft, setSoft] = useState(false), [weight, setWeight] = useState(10)
  const { unwrap, data, live } = projection
  const [pinId, setPinId] = useState('')
  const locked = disabled || !!data || projection.blocked
  const handle = live.handles.find(item => item.id === (live.state?.handle.id ?? pinId)) ?? live.handles[0]
  const target = live.state?.target ?? handle?.target
  const pinMoveDisabled = disabled || !live.state && projection.blocked || !!live.state?.busy
  const points = useMemo(() => {
    if (selection.mode !== 'point') return []
    const selected = new Set(selection.atlas)
    return Array.from(topology.faces.values()).flatMap(face => face.corners.filter(corner => selected.has(corner.pointId)))
  }, [topology, selection.mode, selection.atlas])
  /** Pin to the currently displayed UV samples. Repeating Pin updates targets. */
  const edit = (remove: boolean) => {
    const values: Record<string, UvPin | null> = {}
    for (const { id, uv } of points) values[id] = remove ? null : soft ? { uv, weight } : { uv }
    onEdit({ kind: 'pins', channelId: channel.id, values })
  }
  return <section aria-label="UV Unwrap" className={styles.section}>
    <h3>UV Unwrap</h3>
    <label className={styles.field}>Unwrap method
      <select value={unwrap.method} disabled={locked} onChange={event => unwrap.setMethod(event.target.value as typeof unwrap.method)}>
        <option value="automatic">Automatic (LSCM + convex)</option>
        <option value="lscm">LSCM</option>
        <option value="abf++">ABF++</option>
        <option value="arap">ARAP</option>
        <option value="slim">SLIM</option>
        <option value="convex">Convex (Tutte)</option>
      </select>
    </label>
    <label className="flex items-center gap-2"><input type="checkbox" checked={unwrap.autoCut} disabled={locked}
      onChange={event => unwrap.setAutoCut(event.target.checked)} />Suggest cuts for closed charts</label>
    <details open={selection.mode === 'point'}>
      <summary className={styles.muted}>Pins</summary>
      <label className={styles.field}>UV pin constraint
        <select value={soft ? 'soft' : 'hard'} disabled={locked} onChange={event => setSoft(event.target.value === 'soft')}>
          <option value="hard">Hard</option><option value="soft">Soft</option>
        </select>
      </label>
      {soft && <ModelNumber label="UV pin weight" value={weight} step={1} min={.0001} max={10000} disabled={locked} onChange={setWeight} />}
      <div className={styles.uvActions}>
        <button type="button" className={styles.listButton} disabled={locked || !points.length} onClick={() => edit(false)}>Pin selected UVs</button>
        <button type="button" className={styles.listButton} disabled={locked || !points.some(point => channel.pins?.[point.id])}
          onClick={() => edit(true)}>Unpin selected UVs</button>
      </div>
    </details>
    <label className="flex items-center gap-2"><input type="checkbox" checked={live.enabled}
      disabled={disabled || projection.blocked && !live.state || !!data && !live.state}
      onChange={event => live.setEnabled(event.target.checked)} />Live Unwrap</label>
    {live.enabled && selection.mode === 'point' && handle && target && <>
      <label className={styles.field}>Live pin
        <select value={handle.id} disabled={pinMoveDisabled} onChange={event => {
          live.cancel()
          setPinId(event.target.value)
        }}>
          {live.handles.map(item => <option key={item.id} value={item.id}>{item.pointId} · {item.hard ? 'Hard' : 'Soft'}</option>)}
        </select>
      </label>
      <ModelUvLivePinInput key={`${live.scope}/${handle.id}/${target.join('/')}`} handle={handle} target={target}
        disabled={pinMoveDisabled} onMove={(id, point) => live.move(id, point, 'final')} />
    </>}
    {live.error && <p role="alert">{live.error}</p>}
    {live.state?.error && <p role="alert">{live.state.error}</p>}
    {live.state && <div role="status" className={styles.muted}>
      {live.state.busy ? 'Solving pin move…' : live.state.canApply ? 'Pin move ready' : live.state.error ? 'Last valid UVs' : 'Live pin preview'}
    </div>}
    {unwrap.error && <p role="alert">{unwrap.error}</p>}
    {unwrap.solving && <div role="status" className={styles.muted}>Solving unwrap…</div>}
    {unwrap.result && <div role="status" className={styles.muted}>
      {unwrap.result.chartCount} {unwrap.result.chartCount === 1 ? 'chart' : 'charts'} · {unwrap.result.cuts.length} cuts · {unwrap.result.iterations} iterations
      {unwrap.result.convexCharts > 0 && <> · {unwrap.result.convexCharts} convex</>}
      {!unwrap.result.converged && <> · Last valid layout</>}
    </div>}
    <div className={styles.uvActions}>
      {live.state ? <>
        <button type="button" className={styles.primary} disabled={!live.state.canApply} onClick={projection.apply}>Apply pin move</button>
        <button type="button" className={styles.listButton} onClick={live.cancel}>Cancel pin move</button>
      </> : unwrap.result ? <>
        <button type="button" className={styles.primary} onClick={projection.apply}>Apply unwrap</button>
        <button type="button" className={styles.listButton} onClick={projection.cancel}>Cancel unwrap</button>
      </> : unwrap.solving ? <button type="button" className={styles.listButton} onClick={unwrap.stop}>Stop unwrap</button>
        : <button type="button" className={styles.primary} disabled={locked || !projection.selected.size}
          onClick={unwrap.preview}>Preview unwrap</button>}
    </div>
  </section>
}
