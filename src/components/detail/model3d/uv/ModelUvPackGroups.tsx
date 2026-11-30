'use client'

import { useState } from 'react'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { createUvRigidGroup, resolveUvPackGroup, selectedUvPackIslands, type UvPackGroup, type UvStackBake } from '@/lib/model3d/uv/pack/uvPackGroups'
import { setUvPackGroups, type UvPackingSource } from '@/lib/model3d/uv/pack/uvPackingSource'
import styles from '../ModelTaskWorkspace.module.css'
import type { useModelUvProjection } from './useModelUvProjection'

/** Author rigid metadata directly and stack alignment through the common
 * preview/Apply command. Source face selection identifies group members. */
export function ModelUvPackGroups({ projection, topology, channel, disabled, onChange }: {
  projection: ReturnType<typeof useModelUvProjection>; topology: UvTopology; channel: ModelUvChannel; disabled: boolean
  onChange(value: UvPackingSource): void
}) {
  const [masterChoice, setMaster] = useState<string>()
  const [bake, setBake] = useState<UvStackBake>('master')
  const [error, setError] = useState<string>()
  const { stack } = projection, groups = channel.packing?.groups ?? []
  const islands = selectedUvPackIslands(topology, Array.from(projection.selected))
  const master = masterChoice && islands.includes(masterChoice) ? masterChoice : islands[0]
  const canCreate = !disabled && islands.length >= 2

  /** Keep each group operation in a single authored source update. */
  const write = (update: () => readonly UvPackGroup[]) => {
    try { onChange(setUvPackGroups(channel.packing, update())); setError(undefined) }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }

  return <details>
    <summary className={styles.muted}>Island groups</summary>
    {islands.length < 2 && <p className={styles.muted}>Select at least two islands to create a group.</p>}
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} disabled={!canCreate}
        onClick={() => write(() => [...groups, createUvRigidGroup(topology, groups, islands)])}>Create rigid group</button>
    </div>
    {islands.length >= 2 && <>
      <label className={styles.field}>Stack master<select value={master} disabled={disabled} onChange={event => setMaster(event.target.value)}>
        {islands.map(id => <option key={id} value={id}>{id}</option>)}
      </select></label>
      <label className={styles.field}>Stack bake policy<select value={bake} disabled={disabled} onChange={event => setBake(event.target.value as UvStackBake)}>
        <option value="master">Master island</option><option value="unique">Unstack for unique bakes</option>
      </select></label>
      <button type="button" className={styles.listButton} disabled={!canCreate}
        onClick={() => { setError(undefined); stack.preview(islands, master, bake) }}>Preview stack</button>
    </>}
    {stack.solving && <div className={styles.uvActions}>
      <p role="status">Matching stack islands…</p>
      <button type="button" className={styles.listButton} onClick={stack.stop}>Stop stack preview</button>
    </div>}
    {stack.result && <>
      <p role="status">{stack.result.group.members.length} matched islands · {stack.result.pointCount} aligned points</p>
      <div className={styles.uvActions}>
        <button type="button" className={styles.primary} onClick={projection.apply}>Apply stack</button>
        <button type="button" className={styles.listButton} onClick={projection.cancel}>Cancel stack</button>
      </div>
    </>}
    {(error || stack.error) && <p role="alert">{error ?? stack.error}</p>}
    {groups.map(group => {
      const resolved = resolveUvPackGroup(topology, group)
      return <div key={group.id} className={styles.uvActions} aria-label={`${group.kind} ${group.id}`}>
        <p className={styles.muted}>{group.kind === 'rigid' ? 'Rigid' : 'Stack'} · {resolved?.islands.join(' / ') ?? 'Stale membership'}</p>
        {group.kind === 'stack' && <label className={styles.field}>Existing stack bake policy<select value={group.bake} disabled={disabled}
          onChange={event => {
            const next = event.target.value as UvStackBake
            write(() => groups.map(item => item.id === group.id ? { ...group, bake: next } : item))
          }}>
          <option value="master">Master island</option><option value="unique">Unstack for unique bakes</option>
        </select></label>}
        <button type="button" className={styles.listButton} disabled={disabled}
          onClick={() => write(() => groups.filter(item => item.id !== group.id))}>Dissolve group</button>
      </div>
    })}
  </details>
}
