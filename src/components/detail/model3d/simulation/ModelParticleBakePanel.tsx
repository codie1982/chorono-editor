'use client'

import { useState } from 'react'
import { BakeJobStatusCard } from '@/components/bake/BakeJobStatusCard'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { ModelSimulationSystem } from '@/lib/model3d/simulation/modelSimulation'
import type { useModelParticleBake } from './useModelParticleBake'
import { ModelParticleAction } from './ModelParticleAction'
import styles from './ModelSimulation.module.css'

type Bake = ReturnType<typeof useModelParticleBake>
const MIB = 1024 ** 2

/** Local tool settings select the inclusive output interval without editing physics source. */
function ParticleBakeRange({ bake, system, disabled, stale }: {
  bake: Bake; system: ModelSimulationSystem; disabled: boolean; stale: boolean
}) {
  const duration = Math.round(system.source.settings.durationSeconds * system.source.settings.stepHz)
  const [first, setFirst] = useState(0)
  const [last, setLast] = useState<number>()
  const [budget, setBudget] = useState(8)
  const end = Math.min(last ?? duration, duration)
  const start = Math.min(first, end)
  return <div className={styles.section}>
    {system.playback && <p role="status">{stale ? 'Applied playback is stale' : 'Applied playback'}</p>}
    <div className="grid grid-cols-2 gap-2">
      <label>First tick
        <ScrubInput fieldLabel="First bake tick" value={start} onChange={setFirst}
          min={0} max={end} step={1} integer resetValue={0} disabled={disabled} />
      </label>
      <label>Last tick
        <ScrubInput fieldLabel="Last bake tick" value={end} onChange={setLast}
          min={start} max={duration} step={1} integer resetValue={duration} disabled={disabled} />
      </label>
      <label>Budget (MiB)
          <ScrubInput fieldLabel="Bake budget (MiB)" value={budget} onChange={setBudget}
            min={1} max={16} step={1} integer resetValue={8} disabled={disabled} />
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      <ModelParticleAction icon="refresh" label={system.playback ? 'Re-bake' : 'Prepare Bake'}
        hint="Calculate a preview for the selected fixed-tick range." disabled={disabled}
        onClick={() => bake.prepare(system.id, start, end, budget * MIB)} />
      {system.playback && <ModelParticleAction icon="trash" label="Clear applied playback"
        hint="Remove the applied playback in one Undo step." disabled={disabled} onClick={() => bake.clear(system.id)} />}
    </div>
  </div>
}

/** Shared Bake controls for the Inspector and dock, backed by the same job. */
export function ModelParticleBakePanel({ bake, system, ownerName, disabled, stale = false, onPreview }: {
  bake: Bake; system?: ModelSimulationSystem; ownerName?: string; disabled: boolean; stale?: boolean
  onPreview(timeMs: number): void
}) {
  const { snapshot, ready } = bake
  const busy = snapshot && ['queued', 'running', 'committing'].includes(snapshot.status)
  return <section className={styles.section} aria-label="3D particle Bake">
    {system && <ParticleBakeRange key={system.id} bake={bake} system={system} disabled={disabled || !!busy} stale={stale} />}
    {!system && !snapshot && <p className={styles.muted}>Select a particle system in the Simulation Inspector to prepare playback.</p>}
    {snapshot && <BakeJobStatusCard snapshot={snapshot} sourceLabel={ownerName}
      rangeLabel={ready && `${ready.recipe.firstTick}–${ready.recipe.lastTick} ticks`} qualityLabel="CPU · World XYZ">
      <div className="flex flex-wrap gap-2">
        {ready && <>
          <ModelParticleAction icon="play" label={bake.previewing ? 'End Bake preview' : 'Preview Bake'}
            hint="Scrub the prepared frames in the 3D viewport." disabled={disabled} onClick={() => {
              if (bake.previewing) bake.hidePreview()
              else {
                const { identity, firstTick } = ready.clip
                onPreview((identity.originTimeMs ?? 0) + firstTick * 1000 / identity.stepHz)
                bake.showPreview()
              }
            }} />
          <ModelParticleAction icon="plus" label="Apply playback" hint="Bind this cache in one Undo step."
            disabled={disabled} onClick={() => void bake.apply()} />
        </>}
        {busy && snapshot.status !== 'committing' && <ModelParticleAction icon="pause" label="Cancel Bake"
          hint="Stop the unpublished job." onClick={bake.cancel} />}
        {!busy && <ModelParticleAction icon="trash" label={ready ? 'Discard candidate' : 'Dismiss job'}
          hint="Release the job card and its unpublished results." onClick={bake.discard} />}
      </div>
    </BakeJobStatusCard>}
    {bake.previewing && !bake.frame && <p role="status">Playhead is outside the prepared range.</p>}
    {bake.error && <p role="alert" className={styles.error}>{bake.error}</p>}
  </section>
}
