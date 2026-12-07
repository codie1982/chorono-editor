'use client'

import { useState } from 'react'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvSelection } from './useModelUvSelection'
import { ModelNumber } from '../ModelNumber'
import { ModelUvLivePinInput } from './ModelUvLivePinInput'
import { ModelUvAction } from './ModelUvAction'
import type { ModelUvAtlasActions } from './useModelUvAtlasActions'
import styles from '../ModelTaskWorkspace.module.css'

/** Author exact or weighted targets for selected UV copies and run the selected unwrap
 * job in the same private preview lifecycle as the projection controls. */
export function ModelUvUnwrapControls({ selection, projection, disabled, actions }: {
  selection: ReturnType<typeof useModelUvSelection>
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
  actions: ModelUvAtlasActions
}) {
  const { pinKind, setPinKind, pinWeight, setPinWeight, pin, canPin, canUnpin } = actions
  const { unwrap, data, live } = projection
  const [pinId, setPinId] = useState('')
  const locked = disabled || !!data || projection.blocked
  const handle = live.handles.find(item => item.id === (live.state?.handle.id ?? pinId)) ?? live.handles[0]
  const target = live.state?.target ?? handle?.target
  const pinMoveDisabled = disabled || !live.state && projection.blocked || !!live.state?.busy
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
        <select value={pinKind} disabled={locked} onChange={event => setPinKind(event.target.value === 'soft' ? 'soft' : 'hard')}>
          <option value="hard">Hard</option><option value="soft">Soft</option>
        </select>
      </label>
      {pinKind === 'soft' && <ModelNumber label="UV pin weight" value={pinWeight} step={1} min={.0001} max={10000} disabled={locked} onChange={setPinWeight} />}
      <div className={styles.uvActions}>
        <ModelUvAction label="Pin selected UVs" icon="pin" hint="Add the active pin constraint to selected UV vertices."
          disabled={!canPin} onClick={() => pin()} />
        <ModelUvAction label="Unpin selected UVs" icon="unpin" hint="Remove pin constraints from selected UV vertices."
          disabled={!canUnpin} onClick={() => pin(true)} />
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
        <ModelUvAction label="Apply pin move" icon="apply" hint="Commit the pin and its latest valid unwrap." disabled={!live.state.canApply} onClick={projection.apply} />
        <ModelUvAction label="Cancel pin move" icon="cancel" hint="Discard the preview and keep the current pin targets." onClick={live.cancel} />
      </> : unwrap.result ? <>
        <ModelUvAction label="Apply unwrap" icon="apply" hint="Commit the unwrapped UV layout." onClick={projection.apply} />
        <ModelUvAction label="Cancel unwrap" icon="cancel" hint="Discard the unwrap preview." onClick={projection.cancel} />
      </> : unwrap.solving ? <ModelUvAction label="Stop unwrap" icon="stop" hint="Stop the current unwrap solve." onClick={unwrap.stop} />
        : <ModelUvAction label="Preview unwrap" icon="eye" hint="Preview new UVs for the current selection." disabled={locked || !projection.selected.size}
          onClick={unwrap.preview} />}
    </div>
  </section>
}
