import { ParticlePlaybackSession } from '../playback/ParticlePlaybackSession'
import type { ChronoScene, Layer } from '@/lib/types'
import type { ResourceAllocator, ResourceReservation } from '@/lib/resources/budget/types'
import { ParticleCapture } from '../inspection'
import { particleDeathInFrame, type ParticleDeathRecord } from '../inspection/ParticleDeathIndex'
import type { ParticleCaptureOptions, ParticleCaptureStatus, ParticleMeasurementFrame } from '../inspection'
import { ParticleSceneEnvironment } from '../adapters/ParticleSceneEnvironment'
import { particleSceneDependencyHash } from '../adapters/ParticleSceneDependencies'
import { ParticleProgramCompiler } from './ParticleProgramCompiler'
import type { ParticleProgram } from './ParticleProgramCompiler'
import type { ParticleSimulationSource } from './ParticleSimulationSource'
import { ParticleSimulationRuntime } from './ParticleSimulationRuntime'
import type { ParticleEmissionPlacement } from './ParticleRuntimeTypes'

interface Entry {
  readonly program: ParticleProgram
  readonly environment: ParticleSceneEnvironment
  readonly abort: AbortController
  readonly generation: number
  raw: ParticleSimulationSource
  scene: ChronoScene
  emissionSignature?: string
  runtime?: ParticleSimulationRuntime
  frame?: ParticleMeasurementFrame
  pending?: Promise<void>
  error?: string
  targetTick: number
}
interface SelectedParticle {
  readonly id: string
  readonly identity: ParticleMeasurementFrame['identity']
  death?: ParticleDeathRecord
}

export interface ParticleSessionStatus {
  readonly state: 'empty' | 'preparing' | 'ready' | 'failed'
  readonly error?: string
  readonly debugLimit?: number
  readonly recorded?: boolean
  readonly playback?: boolean
  readonly stale?: boolean
  readonly tick?: number
  readonly generation?: number
  readonly capture?: ParticleCaptureStatus
  readonly selectedParticleId?: string
}

/**
 * Document-owned live inspection/preview service. At most eight system entries
 * are retained, with independent runtime generations, exact current frames and
 * explicit capture owners. Uses existing scene/media preparation and resource
 * admission; no second job queue. All scene commands/history remain external.
 * Capture survives source changes as a stopped, generation-labelled record.
 */
export class ParticleSimulationSession {
  private readonly entries = new Map<string, Entry>()
  private readonly failures = new Map<string, string>()
  private readonly generations = new Map<string, number>()
  private readonly captures = new Map<string, ParticleCapture>()
  private readonly selections = new Map<string, SelectedParticle>()
  private readonly listeners = new Set<() => void>()
  private readonly playback = new ParticlePlaybackSession(() => this.changed())
  private captureView?: { layerId: string; frame: ParticleMeasurementFrame; reservation: ResourceReservation }
  private revision = 0
  private disposed = false

  constructor(private readonly budget: ResourceAllocator) {}
  /** Stable external-store revision; dense data never enters React source state. */
  getRevision = (): number => this.revision
  /** Observe runtime readiness/inspection changes; unsubscribe never changes solver state. */
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }

  /**
   * Request a source-relative exact fixed tick for synchronous drawing. Cold
   * media starts asynchronous preparation and returns undefined; final output
   * callers use prepareFrame to await readiness. Errors remain visible status.
   */
  request(scene: ChronoScene, layer: Layer, timeMs: number, respectCaptureView = true, emission?: ParticleEmissionPlacement): ParticleMeasurementFrame | undefined {
    if (this.disposed) return undefined
    if (respectCaptureView && this.captureView?.layerId === layer.id) return this.captureView.frame
    if (layer.particleEmitter?.mode === 'simulation' && layer.particleEmitter.playback?.enabled) {
      this.remove(layer.id)
      const frame = this.playback.request(scene, layer, timeMs, emission?.signature), capture = this.captures.get(layer.id)
      if (frame && capture?.getStatus().state === 'recording') {
        const status = capture.getStatus()
        if (status.lastCompleteTick !== null && frame.tick < status.lastCompleteTick) capture.stop()
        for (let tick = capture.nextRequiredTick(); tick <= frame.tick && capture.getStatus().state === 'recording'; tick++) {
          const recorded = this.playback.recordedFrame(layer.id, tick)
          if (!recorded) { capture.stop(); break }
          capture.append(recorded)
        }
      }
      return frame
    }
    this.playback.remove(layer.id)
    const raw = layer.particleEmitter?.simulation
    if (layer.particleEmitter?.mode !== 'simulation' || !raw) return undefined
    try {
      let entry = this.entries.get(layer.id)
      if (!entry || entry.raw !== raw || entry.scene !== scene || entry.emissionSignature !== emission?.signature) {
        const program = entry?.raw === raw ? entry.program : new ParticleProgramCompiler().compile(raw)
        const dependencyHash = particleSceneDependencyHash(scene, program.source, layer.id, emission?.signature)
        if (!entry || entry.program.sourceHash !== program.sourceHash || entry.environment.dependencyHash !== dependencyHash) {
          this.remove(layer.id)
          if (this.entries.size >= 8) throw new Error('CPU particle reference profile supports at most eight active systems per document')
          if (!this.generations.has(layer.id) && this.generations.size >= 1024) throw new Error('Particle document system identity capacity exceeded; reopen the document')
          const generation = Math.max(raw.instance.generation, (this.generations.get(layer.id) ?? -1) + 1)
          const environment = new ParticleSceneEnvironment(scene, layer.id, program.source, this.budget, emission)
          entry = { program, environment, raw, scene, emissionSignature: emission?.signature, generation, abort: new AbortController(), targetTick: 0 }
          this.entries.set(layer.id, entry); this.generations.set(layer.id, generation)
          const current = entry
          current.pending = environment.prepare(current.abort.signal).then(() => {
            if (this.entries.get(layer.id) !== current || current.abort.signal.aborted) return
            current.runtime = new ParticleSimulationRuntime(program, environment, this.budget, generation, JSON.stringify([raw.instance.id, layer.id]))
            current.frame = current.runtime.getFrame(); current.pending = undefined
            this.evaluate(layer.id, current); this.changed()
          }).catch(error => {
            if (this.entries.get(layer.id) !== current) return
            if (!current.runtime) current.environment.dispose()
            current.error = error instanceof Error ? error.message : String(error); current.pending = undefined; this.changed()
          })
        } else { entry.raw = raw; entry.scene = scene; entry.emissionSignature = emission?.signature }
      }
      this.failures.delete(layer.id)
      entry.targetTick = Math.max(0, Math.min(Math.floor((timeMs - (layer.startMs ?? 0)) / 1000 * entry.program.source.settings.stepHz + 1e-9), entry.program.source.settings.stepHz * entry.program.source.settings.durationSeconds))
      if (entry.runtime && !entry.error && !entry.pending) this.evaluate(layer.id, entry)
      return entry.error ? undefined : entry.frame
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const current = this.entries.get(layer.id)
      if (current?.raw !== raw) this.remove(layer.id)
      else if (current) { current.error = message; if (current.runtime) current.frame = current.runtime.getFrame(); this.captures.get(layer.id)?.stop() }
      if (this.failures.get(layer.id) !== message) { this.failures.set(layer.id, message); this.changed() }
      return undefined
    }
  }

  /** Await independent media readiness and reject unavailable/stale source instead of exporting an empty frame. */
  async prepareFrame(scene: ChronoScene, layer: Layer, timeMs: number, signal?: AbortSignal, emission?: ParticleEmissionPlacement): Promise<ParticleMeasurementFrame> {
    this.request(scene, layer, timeMs, false, emission)
    await this.playback.ready(layer.id)
    const entry = this.entries.get(layer.id)
    while (entry?.pending) { await entry.pending; if (this.entries.get(layer.id) !== entry) throw new Error('Particle source changed during frame preparation'); if (signal?.aborted || this.disposed) throw new Error('Particle frame cancelled') }
    if (signal?.aborted || this.disposed) throw new Error('Particle frame cancelled')
    const frame = this.request(scene, layer, timeMs, false, emission)
    if (!frame) throw new Error(this.getStatus(layer.id).error ?? 'Particle frame is unavailable')
    return frame
  }

  /** Borrow current immutable frame synchronously, only while this document owner is live. */
  frame(layerId: string): ParticleMeasurementFrame | undefined {
    if (this.disposed) return
    if (this.captureView?.layerId === layerId) return this.captureView.frame
    const applied = this.playback.frame(layerId)
    if (applied) return applied
    const entry = this.entries.get(layerId)
    return entry && !entry.error && entry.frame?.tick === entry.targetTick ? entry.frame : undefined
  }

  /** Small detached UI state; capture/current-frame identity cannot be mixed implicitly. */
  getStatus(layerId: string): ParticleSessionStatus {
    const frame = this.frame(layerId), selected = this.selectionFor(layerId, frame)?.id
    if (this.captureView?.layerId === layerId) return { state: 'ready', recorded: true, tick: frame?.tick,
      generation: frame?.identity.generation, capture: this.captures.get(layerId)?.getStatus(), selectedParticleId: selected }
    const applied = this.playback.status(layerId)
    if (applied) return { ...applied, selectedParticleId: selected, capture: this.captures.get(layerId)?.getStatus() }
    const entry = this.entries.get(layerId), error = this.failures.get(layerId) ?? entry?.error
    const debug = entry?.raw.asset.topology.nodes.find(node => node.kind === 'output.debug')
    return { debugLimit: debug ? entry?.raw.asset.parameters[debug.id]?.limit ?? 200 : undefined, state: error ? 'failed' : entry?.pending ? 'preparing' : frame ? 'ready' : 'empty', error,
      tick: frame?.tick, generation: entry?.generation, capture: this.captures.get(layerId)?.getStatus(), selectedParticleId: selected }
  }

  /** Bind the requested decimal ID to the currently displayed incarnation.
   * Partial digits can be entered without finding a row. A new source or
   * runtime generation cannot reuse an earlier selection by serial alone. */
  select(layerId: string, particleId: string): void {
    const frame = this.frame(layerId), id = particleId.replace(/[^0-9]/g, '').slice(0, 20)
    if (!id) { if (this.selections.delete(layerId)) this.changed(); return }
    if (!frame || this.selectionFor(layerId, frame)?.id === id) return
    if (this.selections.size >= 1024 && !this.selections.has(layerId)) this.selections.delete(this.selections.keys().next().value!)
    this.selections.set(layerId, { id, identity: frame.identity, death: particleDeathInFrame(frame, id) })
    this.changed()
  }

  /** Borrow exact terminal state for the currently selected incarnation.
   * A rewind cannot show a death from a later tick or a different recording. */
  selectedDeath(layerId: string): ParticleDeathRecord | undefined {
    const frame = this.frame(layerId), selection = this.selectionFor(layerId, frame)
    if (!frame || !selection) return
    if (this.captureView?.layerId === layerId) return this.captures.get(layerId)?.death(selection.id, frame.tick)
    if (this.playback.status(layerId)) return this.playback.death(layerId, selection.id, frame.tick)
    if (selection.death && selection.death.tick <= frame.tick) return selection.death
    const capture = this.captures.get(layerId), latest = capture?.getStatus().lastCompleteTick
    return capture?.matches(frame.identity) && latest != null ? capture.death(selection.id, Math.min(latest, frame.tick)) : undefined
  }

  /** Resolve the selected serial only inside its original physical recording. */
  private selectionFor(layerId: string, frame: ParticleMeasurementFrame | undefined): SelectedParticle | undefined {
    const selection = this.selections.get(layerId)
    return selection && frame && selection.identity.systemInstanceId === frame.identity.systemInstanceId
      && selection.identity.generation === frame.identity.generation && selection.identity.sourceHash === frame.identity.sourceHash ? selection : undefined
  }

  /** Start a full tick capture at/after the current frame; replacing an old capture is an explicit user action. */
  beginCapture(layerId: string, options: ParticleCaptureOptions): void {
    const frame = this.frame(layerId)
    if (!frame || options.startTick < frame.tick) throw new Error('Live capture must start at the current/future tick; reset or seek first')
    if (this.captureView?.layerId === layerId) throw new Error('Return to live view before starting capture')
    const capture = new ParticleCapture(frame.identity, options, this.budget)
    if (!this.captures.has(layerId) && this.captures.size >= 8) { const oldest = this.captures.keys().next().value!; this.captures.get(oldest)!.dispose(); this.captures.delete(oldest) }
    this.captures.get(layerId)?.dispose(); this.captures.set(layerId, capture)
    capture.append(frame); this.changed()
  }
  /** Read the existing bounded capture owner; callers may query/export but must not dispose a borrowed owner. */
  capture(layerId: string): ParticleCapture | undefined { return this.captures.get(layerId) }
  /** Explicit stop preserves the last full tick and never claims the requested window completed. */
  stopCapture(layerId: string): void { this.captures.get(layerId)?.stop(); this.changed() }

  /** View one exact recorded tick without resuming/rewinding the live solver. Only one diagnostic view is owned per document; memory admission precedes parsing. Null restores live drawing. */
  showCaptureTick(layerId: string, tick: number | null): void {
    if (tick === null) { this.releaseCaptureView(); this.changed(); return }
    const capture = this.captures.get(layerId)
    if (!capture) throw new Error('This interval was not recorded')
    const reservation = this.budget.reserve('preview', 64 * 1024 ** 2)
    if (!reservation) throw new Error('Recorded particle view memory admission refused')
    try {
      const frame = capture.frame(tick)
      if (!frame) throw new Error('This tick was not recorded')
      reservation.commit(); this.releaseCaptureView(); this.captureView = { layerId, frame, reservation }; this.changed()
    } catch (error) { reservation.release(); throw error }
  }

  /** Drop the diagnostic snapshot before releasing its worst-case record-copy charge. */
  private releaseCaptureView(): void { const view = this.captureView; this.captureView = undefined; view?.reservation.release() }

  /** Reset the live generation without editing source or history. A host with
   * the current source supplies playbackEnabled to handle an Undo that removes
   * the binding before the next render refreshes the cached playback lease. */
  reset(layerId: string, playbackEnabled = this.playback.status(layerId) !== undefined): void {
    if (playbackEnabled) throw new Error('Clear applied playback before resetting the live generation')
    this.playback.remove(layerId)
    if (this.captureView?.layerId === layerId) this.releaseCaptureView()
    this.remove(layerId)
    this.changed()
  }

  /** Prune deleted/disabled systems at document commit; source invalidation is rechecked on the next frame. */
  reconcile(scene: ChronoScene): void {
    for (const id of Array.from(this.entries.keys())) if (!scene.layers.some(layer => layer.id === id && layer.particleEmitter?.mode === 'simulation' || layer.id === id && layer.instanceOf)) this.remove(id)
  }

  /** Dispose every owned runtime, capture, media pin and listener at document replacement/unmount. */
  dispose(): void {
    this.disposed = true
    this.playback.dispose()
    this.releaseCaptureView()
    for (const id of Array.from(this.entries.keys())) this.remove(id)
    this.captures.forEach(capture => capture.dispose()); this.captures.clear(); this.listeners.clear(); this.selections.clear(); this.failures.clear(); this.generations.clear()
  }

  /** Replay backwards deterministically, or append every intermediate exact frame during forward capture. */
  private evaluate(id: string, entry: Entry, schedule = true): void {
    let runtime = entry.runtime!
    if (entry.frame && entry.targetTick < entry.frame.tick) {
      this.captures.get(id)?.stop(); runtime.dispose()
      runtime = new ParticleSimulationRuntime(entry.program, entry.environment, this.budget, entry.generation, JSON.stringify([entry.raw.instance.id, id])); entry.runtime = runtime
    }
    let frame = runtime.getFrame(), changed = frame.tick !== entry.frame?.tick
    let steps = 0
    while (frame.tick < entry.targetTick && steps++ < 32) {
      frame = runtime.step(); changed = true
      const selection = this.selectionFor(id, frame)
      if (selection && !selection.death) selection.death = particleDeathInFrame(frame, selection.id)
      const capture = this.captures.get(id)
      if (capture?.getStatus().state === 'recording') capture.append(frame)
    }
    entry.frame = frame
    if (changed) this.changed()
    if (schedule && frame.tick !== entry.targetTick && !entry.pending) {
      const pending = (async () => {
        do {
          await new Promise<void>(resolve => setTimeout(resolve, 0))
          if (this.entries.get(id) !== entry || entry.abort.signal.aborted) return
          this.evaluate(id, entry, false)
        } while (entry.frame?.tick !== entry.targetTick)
      })().catch(error => {
        if (this.entries.get(id) !== entry) return
        entry.error = error instanceof Error ? error.message : String(error)
        entry.frame = entry.runtime?.getFrame(); this.captures.get(id)?.stop()
      }).finally(() => { if (this.entries.get(id) === entry && entry.pending === pending) { entry.pending = undefined; this.changed() } })
      entry.pending = pending
    }
  }

  /** Release a source generation while preserving its stopped diagnostic capture. */
  private remove(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.delete(id); entry.abort.abort(); entry.runtime?.dispose(); entry.environment.dispose(); this.captures.get(id)?.stop()
  }
  /** Publish a scalar revision after owned state changes. */
  private changed(): void { this.revision++; this.listeners.forEach(listener => listener()) }
}
