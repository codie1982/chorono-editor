'use client'

import { useState, useSyncExternalStore } from 'react'
import { editorOutputResources, downloadOutput } from '@/lib/export/resources'
import { particleCaptureOutput } from '@/lib/particles/inspection/ParticleCaptureOutput'
import type { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { ModelParticleAction } from './ModelParticleAction'

/** Record and export complete 3D frames through the existing document session and output resource owner. */
export function ModelParticleCapture({ session, layerId, stepHz, maxTick, onSeek, onPause }: {
  session: ParticleSimulationSession; layerId: string; stepHz: number; maxTick: number
  onSeek(timeMs: number): void; onPause(): void
}) {
  useSyncExternalStore(session.subscribe, session.getRevision, session.getRevision)
  const status = session.getStatus(layerId)
  const capture = session.capture(layerId)
  const frame = session.frame(layerId)
  const recordedTick = status.recorded ? status.tick ?? null : null
  const [seconds, setSeconds] = useState(5)
  const [memory, setMemory] = useState(16)
  const [events, setEvents] = useState(100000)
  const [error, setError] = useState('')
  const recording = status.capture?.state === 'recording'
  const first = capture?.firstCompleteTick
  const last = status.capture?.lastCompleteTick

  /** Show a rejected capture operation in this dock without replacing the previous recording. */
  const run = (operation: () => void) => {
    try { operation(); setError('') }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Display the complete recorded tick on the existing native 3D playhead in milliseconds. */
  const viewTick = (tick: number) => run(() => {
    session.showCaptureTick(layerId, tick)
    const identity = session.frame(layerId)?.identity
    onPause()
    onSeek((identity?.originTimeMs ?? 0) + tick * 1000 / (identity?.stepHz ?? stepHz))
  })
  /** Serialize the current recording and release the output lease after download dispatch. */
  const download = async (format: 'json' | 'csv') => {
    if (!capture) return
    try {
      const lease = await editorOutputResources.run(async scope => particleCaptureOutput(capture, format, scope))
      try { downloadOutput(lease, blob => blob, `particles-${layerId}.${format}`) } finally { lease.release() }
      setError('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }

  return <section className="min-w-0 space-y-3 text-xs" aria-label="Particle capture">
    <header className="space-y-1">
      <h3 className="text-sm font-semibold">Record a Tick Range</h3>
      <p>Start at the current tick, then play or seek forward. Stop to export the completed ticks.</p>
    </header>
    {(error || status.error) && <p role="alert" className="text-red-300">{error || status.error}</p>}
    <div className="grid grid-cols-[repeat(auto-fit,minmax(76px,1fr))] gap-2">
      {([['Duration (s)', seconds, setSeconds], ['Memory (MiB)', memory, setMemory], ['Event Limit', events, setEvents]] as const)
        .map(([label, value, set]) => <label className="min-w-0 space-y-1" key={label}>
          <span>{label}</span><input type="number" min={1} className="min-h-11 w-full rounded border border-[var(--desktop-line)] bg-[var(--desktop-raised)] px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
            value={Number.isNaN(value) ? '' : value} onChange={event => set(event.target.valueAsNumber)} />
        </label>)}
    </div>
    <div role="group" aria-label="Recording controls" className="flex flex-wrap gap-2">
      <ModelParticleAction icon="record" label="Start Recording" hint="Record complete ticks as the simulation advances."
        disabled={!frame || recordedTick !== null || recording}
        onClick={() => run(() => {
          if (!frame) return
          session.beginCapture(layerId, { startTick: frame.tick, endTick: Math.min(maxTick, frame.tick + stepHz * seconds),
            maxBytes: memory * 1024 ** 2, maxEvents: events })
        })} />
      <ModelParticleAction icon="stop" label="Stop Recording" hint="Finish the recording and keep the complete ticks."
        disabled={!recording} onClick={() => run(() => session.stopCapture(layerId))} />
    </div>
    <p role="status">Recording: {status.capture?.state ?? 'none'} · last complete tick {last ?? '—'}
      {status.capture?.missingFromTick != null && ` · missing from tick ${status.capture.missingFromTick}`}</p>
    <div role="group" aria-label="Export recording" className="flex flex-wrap gap-2">
      <ModelParticleAction icon="download" label="Export JSON" hint="Download recorded positions, velocities, events, and hits."
        disabled={!capture} onClick={() => void download('json')} />
      <ModelParticleAction icon="download" label="Export CSV" hint="Download recorded particle and event data as a table."
        disabled={!capture} onClick={() => void download('csv')} />
    </div>
    {first != null && last != null && <div className="space-y-2 border-t border-[var(--desktop-line)] pt-2">
      <label className="block">Recorded tick · {recordedTick ?? 'Live'}
        <input type="range" className="w-full" min={first} max={last} value={recordedTick ?? last}
          onChange={event => viewTick(event.target.valueAsNumber)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <ModelParticleAction icon="stepBack" label="View First Tick" hint="Freeze the viewport on the first complete recorded tick."
          onClick={() => viewTick(first)} />
        <ModelParticleAction icon="refresh" label="Return to Live" hint="Show live frames again without discarding the recording."
          disabled={recordedTick === null} onClick={() => run(() => session.showCaptureTick(layerId, null))} />
      </div>
    </div>}
  </section>
}
