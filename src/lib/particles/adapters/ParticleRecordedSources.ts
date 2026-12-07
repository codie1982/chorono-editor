import type { ChronoScene } from '@/lib/types'
import { validParticleSerial } from '../inspection/ParticleMeasurementValidation'
import type { ParticleVector, ParticleMeasurement, ParticleEvent } from '../inspection'
import { particlePlaybackAssetService, type ParticlePlaybackLease } from '../playback/ParticlePlaybackAssetService'
import { heldParticlePlaybackTick, type ParticlePlaybackClip } from '../playback/ParticlePlaybackClip'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { evaluatedParticleSourceHash } from '../simulation/ParticleSourceIdentity'
import { particleParameterTimelineHash, particleParameterTimelines } from './ParticleParameterSampling'

/** Inactive placement fields do not retain obsolete layer dependencies. */
export function particleGeometrySourceIds(source: ParticleSimulationSource): readonly string[] {
  return source.asset.topology.nodes.flatMap(node => {
    const p = source.asset.parameters[node.id]
    return p?.sourceLayerId && (node.kind === 'source.emitMesh' || p.shape === 'path') ? [p.sourceLayerId] : []
  })
}

/** Immutable applied playback and point helper inputs, also used to mark
 * dependent particle jobs stale. Unselected helpers contribute no input. */
export function particleEmissionInputs(scene: ChronoScene, source: ParticleSimulationSource, emitterId: string) {
  const points = new Map<string, ParticleVector>()
  const recordings = Object.entries(source.asset.parameters).flatMap(([nodeId, settings]) => {
    if (settings.shape === 'pointHelper' && settings.pointHelperId) {
      const helper = scene.editorGuides?.helpers?.find(item => item.id === settings.pointHelperId && item.kind === 'point')
      if (!helper?.points[0]) throw new Error(`Particle source ${nodeId}: Point Helper is missing`)
      points.set(helper.id, [helper.points[0].x * source.settings.metersPerPixel, helper.points[0].y * source.settings.metersPerPixel])
    }
    if (settings.shape !== 'recordedParticle') return []
    const layer = scene.layers.find(item => item.id === settings.recordingLayerId)
    const binding = layer?.particleEmitter?.playback, recordedSource = layer?.particleEmitter?.simulation
    const asset = scene.assets.find(item => item.id === binding?.assetId && item.type === 'particlePlayback')
    if (!layer || layer.id === emitterId || !binding?.enabled || !asset || !recordedSource ||
      recordedSource.asset.topology.spatialMode !== 'plane2d' || !validParticleSerial(settings.recordingParticleId))
      throw new Error(`Particle source ${nodeId}: choose an independent applied 2D recording and stable particle ID`)
    const program = new ParticleProgramCompiler().compile(recordedSource)
    if (program.sourceHash !== binding.sourceHash)
      throw new Error(`Particle source ${nodeId}: apply the recording from the current source settings first`)
    // The clip is otherwise an explicit immutable geometry/trajectory input.
    // Compare only this producer's own clock, without recursively solving or
    // rehashing the applied clips it may use in turn.
    if (particleParameterTimelineHash(particleParameterTimelines(scene, program.source, layer.id)) !== binding.parameterTimelineHash)
      throw new Error(`Particle source ${nodeId}: physics Timeline changed. Re-bake its recording first`)
    return [{ nodeId, layerId: layer.id, startMs: layer.startMs ?? 0, binding, asset, particleId: settings.recordingParticleId,
      eventId: settings.recordingEventId, scale: source.settings.metersPerPixel / recordedSource.settings.metersPerPixel }]
  })
  return { points, recordings }
}

type RecordingInput = ReturnType<typeof particleEmissionInputs>['recordings'][number]
type EventSample = { readonly timeSeconds: number; readonly position: ParticleVector; readonly id: string }
type ParticleTickSample = { tick: number; available: boolean; held?: ParticleMeasurement; upcoming?: ParticleMeasurement; birth?: ParticleEvent }

/** Own bounded applied-clip leases and source-event lookups. Reads never
 * start the producer solver and hold only a published playback tick. */
export class ParticleRecordedSources {
  private readonly leases = new Map<string, ParticlePlaybackLease>()
  private readonly resolved = new Map<string, { clip: ParticlePlaybackClip; input: RecordingInput; event?: EventSample; sample?: ParticleTickSample }>()
  private disposed = false
  constructor(private readonly inputs: readonly RecordingInput[], private readonly originMs: number) {}

  /** Resolve recordings once per prepared environment. A cancelled or stale
   * acquisition releases its lease before publishing reference access. */
  async prepare(signal?: AbortSignal): Promise<void> {
    for (const input of this.inputs) {
      let lease = this.leases.get(input.asset.id)
      if (!lease) {
        lease = await particlePlaybackAssetService.acquire(input.asset, { signal })
        if (this.disposed || signal?.aborted) { lease.release(); throw new Error('Particle source recording preparation cancelled') }
        this.leases.set(input.asset.id, lease)
      }
      const clip = lease.value
      if (clip.identity.sourceHash !== evaluatedParticleSourceHash(input.binding.sourceHash, input.binding.dependencyHash) ||
        clip.dependencyHash !== input.binding.dependencyHash || clip.identity.spatialMode !== 'plane2d')
        throw new Error(`Particle source ${input.nodeId}: applied recording identity does not match its asset`)
      const event = input.eventId ? await this.findEvent(clip, input, signal) : undefined
      if (this.disposed || signal?.aborted) throw new Error('Particle source recording preparation cancelled')
      this.resolved.set(input.nodeId, { clip, input, event })
    }
  }

  /** Return the exact recorded event and its destination-relative seconds. */
  event(nodeId: string): EventSample | undefined { return this.resolved.get(nodeId)?.event }

  /** Read the selected stable particle from the most recent complete tick.
   * Its exact birth point bridges the remainder of the tick of a substep
   * birth. Before birth, from known death and outside the clip, skip emission. */
  position(nodeId: string, timeSeconds: number): ParticleVector | undefined {
    const record = this.resolved.get(nodeId)
    if (!record) throw new Error(`Particle source ${nodeId}: applied recording is unprepared`)
    if (record.event) return record.event.position
    const { clip, input } = record, timeMs = this.originMs + timeSeconds * 1000
    const startMs = clip.identity.originTimeMs ?? input.startMs
    if (timeMs < startMs) return undefined
    const tick = heldParticlePlaybackTick(timeMs, startMs, clip.identity.stepHz)
    if (record.sample?.tick !== tick) {
      const frame = clip.frame(tick), next = frame ? clip.frame(tick + 1) : undefined
      record.sample = { tick, available: !!frame, held: frame?.particles.find(item => item.particleId === input.particleId),
        upcoming: next?.particles.find(item => item.particleId === input.particleId),
        birth: next?.events.find(item => item.type === 'birth' && item.particleId === input.particleId) }
    }
    const { available, held, upcoming, birth } = record.sample
    if (!available) return undefined
    const relativeSeconds = (timeMs - startMs) / 1000
    if (upcoming?.deathTimeSeconds != null && upcoming.deathTimeSeconds <= relativeSeconds) return undefined
    if (held?.alive) return this.convert(held.position, input.scale)
    return !held && birth?.position && birth.timeSeconds <= relativeSeconds ? this.convert(birth.position, input.scale) : undefined
  }

  /** Drop every owned playback lease on terminal completion or cancellation. */
  dispose(): void {
    this.disposed = true; this.resolved.clear()
    this.leases.forEach(lease => lease.release()); this.leases.clear()
  }

  /** Native IDs name their exact tick. External legacy IDs use a bounded scan
   * that yields so cancellation never waits for an entire long recording. */
  private async findEvent(clip: ParticlePlaybackClip, input: RecordingInput, signal?: AbortSignal): Promise<EventSample> {
    const nativeTick = input.eventId?.match(/^(?:event:\d+:|hit:)(\d+):/)?.[1]
    const likelyTick = nativeTick !== undefined && Number.isSafeInteger(Number(nativeTick)) ? Number(nativeTick) : undefined
    const likely = likelyTick === undefined ? undefined : clip.frame(likelyTick)
    const indexed = likely?.events.some(item => item.id === input.eventId && item.particleId === input.particleId) ? likelyTick : undefined
    const start = indexed ?? clip.firstTick, end = indexed ?? clip.lastTick
    for (let tick = start; tick <= end; tick++) {
      if (indexed === undefined && tick > start && tick % 128 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0))
      if (this.disposed || signal?.aborted) throw new Error('Particle source recording preparation cancelled')
      const frame = indexed !== undefined ? likely : clip.frame(tick)
      const event = frame?.events.find(item => item.id === input.eventId && item.particleId === input.particleId)
      if (!frame || !event) continue
      const hit = frame.hits.find(item => item.eventId === event.id)
      const particle = frame.particles.find(item => item.particleId === event.particleId)
      const position = event.position ?? hit?.point ?? (event.type === 'death' || event.timeSeconds === frame.timeSeconds ? particle?.position : undefined)
      if (!position) throw new Error(`Particle source ${input.nodeId}: recorded event has no exact position. Bake the source again.`)
      return { id: event.id, position: this.convert(position, input.scale),
        timeSeconds: ((clip.identity.originTimeMs ?? input.startMs) - this.originMs) / 1000 + event.timeSeconds }
    }
    throw new Error(`Particle source ${input.nodeId}: recorded event or particle is missing`)
  }

  private convert(position: ParticleVector, scale: number): ParticleVector { return [position[0] * scale, position[1] * scale] }
}
