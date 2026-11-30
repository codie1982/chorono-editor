'use client'

import { ModelParticleAction } from './ModelParticleAction'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import type { ModelSimulationRuntime } from './ModelSimulationPanel'
import styles from './ModelSimulation.module.css'

/** Drive the existing private 3D playhead and the selected system's exact
 * fixed ticks. A recorded view stays frozen until Live is selected or scrubbed. */
export function ModelSimulationTransport({ model, runtime }: { model: ModelClipEditor; runtime: ModelSimulationRuntime }) {
  const { active, session } = runtime
  const { playback, durationMs } = model
  const id = active && runtime.layerId(active.id)
  const status = id ? session.getStatus(id) : undefined
  const frame = id ? session.frame(id) : undefined
  const capture = id ? session.capture(id) : undefined
  const rate = active?.source.settings.stepHz ?? 60
  const tick = status?.recorded ? frame?.tick ?? 0 : Math.floor(playback.currentTimeMs * rate / 1000 + 1e-9)
  const first = status?.recorded ? capture?.firstCompleteTick ?? tick : 0
  const last = status?.recorded ? status.capture?.lastCompleteTick ?? tick : Math.round((active?.source.settings.durationSeconds ?? 0) * rate)
  const preparing = status?.state === 'preparing'

  /** Seek on the same clock in milliseconds and clear any frozen view. */
  const seek = (time: number) => {
    playback.handlePause()
    if (id && status?.recorded) session.showCaptureTick(id, null)
    playback.handleSeek(time)
  }
  /** Step one measured tick, clamping to the active source or recording. */
  const step = (direction: number) => {
    if (!id) return
    const next = Math.max(first, Math.min(last, tick + direction))
    playback.handlePause()
    try {
      if (status?.recorded) session.showCaptureTick(id, next)
      playback.handleSeek(next * 1000 / (frame?.identity.stepHz ?? rate))
    } catch (error) {
      model.setError(error instanceof Error ? error.message : String(error))
    }
  }

  return <div role="group" className={styles.transport} aria-label="Simulation transport">
    <div className={styles.transportControls}>
      <ModelParticleAction icon="stepBack" label="Previous Tick" hint="Pause and move back by one simulation tick."
        disabled={!active || preparing || tick <= first} onClick={() => step(-1)} />
      <ModelParticleAction icon={playback.isPlaying ? 'pause' : 'play'} label={playback.isPlaying ? 'Pause Simulation' : 'Play Simulation'}
        hint={playback.isPlaying ? 'Pause at the current playhead time.' : 'Play the simulation from the current playhead time.'}
        className={styles.primary} disabled={!playback.isPlaying && (!active || status?.state === 'failed')}
        onClick={() => {
          if (id && status?.recorded) session.showCaptureTick(id, null)
          playback.handlePlayToggle()
        }} />
      <ModelParticleAction icon="stepForward" label="Next Tick" hint={`Pause and advance by one simulation tick (1/${rate} second).`}
        disabled={!active || preparing || tick >= last} onClick={() => step(1)} />
      {status?.recorded && <ModelParticleAction icon="refresh" label="Return to Live"
        hint="Leave the frozen recording and show the live simulation at the playhead." onClick={() => seek(playback.currentTimeMs)} />}
    </div>
    <input aria-label="Simulation time" type="range" min={0} max={durationMs} step={1} disabled={!active}
      aria-valuetext={`${(playback.currentTimeMs / 1000).toFixed(3)} seconds`}
      value={playback.currentTimeMs} onChange={event => seek(event.target.valueAsNumber)} />
    <div className={styles.readout}>
      <span>{(playback.currentTimeMs / 1000).toFixed(3)} s</span>
      <small>{status?.recorded ? 'Recorded' : preparing ? 'Preparing' : 'Tick'} {frame?.tick ?? '—'}</small>
    </div>
  </div>
}
