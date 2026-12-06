import { evaluatedParticleSourceHash } from '../simulation/ParticleSourceIdentity'
import type { ChronoScene, Layer } from '@/lib/types'
import type { ParticleMeasurementFrame } from '../inspection'
import type { ParticleDeathRecord } from '../inspection/ParticleDeathIndex'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import { particleSceneDependencyHash } from '../adapters/ParticleSceneDependencies'
import { particlePlaybackAssetService, type ParticlePlaybackLease } from './ParticlePlaybackAssetService'
import type { ParticleSessionStatus } from '../simulation/ParticleSimulationSession'
import { heldParticlePlaybackTick } from './ParticlePlaybackClip'

interface Entry {
  key: string; abort: AbortController; pending?: Promise<void>; lease?: ParticlePlaybackLease
  frame?: ParticleMeasurementFrame; error?: string; stale: boolean; tick: number
}

/** Document/output-scoped lease owner for at most eight solver-free applied clips. Source edits mark playback stale while preserving the accepted previous result. */
export class ParticlePlaybackSession {
  private readonly entries = new Map<string, Entry>()
  constructor(private readonly changed: () => void) {}

  /** Cold requests load through the shared preparation queue. The live native placement signature participates in staleness. Reads hold the previous complete tick only within the recorded range. */
  request(scene: ChronoScene, layer: Layer, timeMs: number, emissionSignature?: string): ParticleMeasurementFrame | undefined {
    const binding = layer.particleEmitter?.playback
    if (!binding?.enabled) { this.remove(layer.id); return undefined }
    try {
      const asset = scene.assets.find(asset => asset.id === binding.assetId)
      if (!asset || asset.type !== 'particlePlayback') {
        // A removed input cannot keep publishing or pinning the previous clip.
        if (this.entries.get(layer.id)?.key) this.remove(layer.id)
        throw new Error('Applied particle playback asset is missing')
      }
      const key = JSON.stringify([asset.url, binding.generationId, binding.sourceHash, binding.dependencyHash]), old = this.entries.get(layer.id)
      let entry = old
      if (!entry || entry.key !== key) {
        this.remove(layer.id)
        while (this.entries.size >= 8) this.remove(this.entries.keys().next().value!)
        entry = { key, abort: new AbortController(), stale: false, tick: 0 }
        this.entries.set(layer.id, entry)
        const current = entry
        current.pending = particlePlaybackAssetService.acquire(asset, { signal: current.abort.signal }).then(lease => {
          if (this.entries.get(layer.id) !== current) { lease.release(); return }
          if (lease.value.identity.sourceHash !== evaluatedParticleSourceHash(binding.sourceHash, binding.dependencyHash) || lease.value.dependencyHash !== binding.dependencyHash) { lease.release(); throw new Error('Applied particle binding/clip identity mismatch') }
          current.lease = lease; current.pending = undefined; this.changed()
        }).catch(error => { if (this.entries.get(layer.id) === current) { current.error = String(error); current.pending = undefined; this.changed() } })
      }
      const previousStale = entry.stale
      try {
        const source = layer.particleEmitter?.simulation
        if (!source) throw new Error('Source is unavailable')
        entry.stale = new ParticleProgramCompiler().compile(source).sourceHash !== binding.sourceHash
          || particleSceneDependencyHash(scene, source, layer.id, emissionSignature) !== binding.dependencyHash
      } catch { entry.stale = true }
      const clip = entry.lease?.value
      if (!clip) return undefined
      const originMs = clip.identity.originTimeMs ?? layer.startMs ?? 0
      if (timeMs < originMs) throw new Error('Particle playback time is outside the recorded interval')
      entry.tick = heldParticlePlaybackTick(timeMs, originMs, clip.identity.stepHz)
      if (entry.frame?.tick === entry.tick && !entry.error) {
        if (entry.stale !== previousStale) this.changed()
        return entry.frame
      }
      const frame = clip.frame(entry.tick)
      if (!frame) throw new Error(`Particle playback tick ${entry.tick} is outside the recorded interval ${clip.firstTick}–${clip.lastTick}`)
      entry.error = undefined; entry.frame = frame; this.changed(); return frame
    } catch (error) {
      const entry = this.entries.get(layer.id)
      const message = error instanceof Error ? error.message : String(error)
      if (entry) {
        const changed = !!entry.frame || entry.error !== message
        entry.frame = undefined; entry.error = message
        if (changed) this.changed()
      }
      else { this.entries.set(layer.id, { key: '', abort: new AbortController(), stale: true, tick: 0, error: message }); this.changed() }
      return undefined
    }
  }

  /** Await one cold load; error publication remains separate from source/history. */
  async ready(layerId: string): Promise<void> { await this.entries.get(layerId)?.pending }
  /** Borrow the most recently requested complete tick while its pin lives. */
  frame(layerId: string): ParticleMeasurementFrame | undefined { return this.entries.get(layerId)?.frame }
  /** Detached exact tick for capture traversal; the clip remains pinned by this session. */
  recordedFrame(layerId: string, tick: number): ParticleMeasurementFrame | undefined { return this.entries.get(layerId)?.lease?.value.frame(tick) }
  /** Borrow the currently pinned clip's exact terminal row, if its tick has passed. */
  death(layerId: string, particleId: string, tick: number): ParticleDeathRecord | undefined {
    return this.entries.get(layerId)?.lease?.value.death(particleId, tick)
  }

  /** Detached status exposes staleness explicitly, without silently switching solver authority. */
  status(layerId: string): ParticleSessionStatus | undefined {
    const entry = this.entries.get(layerId)
    return entry && { state: entry.error ? 'failed' : entry.pending ? 'preparing' : entry.frame ? 'ready' : 'empty',
      error: entry.error, tick: entry.frame?.tick, generation: entry.frame?.identity.generation, playback: true, stale: entry.stale }
  }
  /** Release a clip pin only after dropping borrowed frame/entry references. */
  remove(id: string): void { const entry = this.entries.get(id); this.entries.delete(id); entry?.abort.abort(); entry?.lease?.release() }
  /** Release every pending load and clip pin; repeat disposal is harmless. */
  dispose(): void { Array.from(this.entries.keys()).forEach(id => this.remove(id)) }
}
