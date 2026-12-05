import { sampleParticleGrid, sampleParticleVolume } from './ParticleEmissionShape'
import { ParticleEmissionAccumulator } from '../runtime/ParticleEmissionAccumulator'
import { ParticleRandom } from '../runtime/ParticleRandom'
import { hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { spatialAdd } from '@/lib/geometry/math/spatialVector'
import type { ParticleGraphNode } from '../graph'
import type { ParticleVector } from '../inspection'
import type { ParticleTickContext } from './ParticleRuntimeTypes'
import type { ParticleNodeParameters } from './ParticleSimulationSource'

/** Independent RNG channel address; adding a color channel cannot change emission or velocity. */
export function particleChannelRandom(context: ParticleTickContext, serial: string, nodeId: string, channel: string): number {
  const seed = parseInt(hashCanonicalRecords('particle-channel-v1', [String(context.program.source.instance.seed), context.program.source.instance.id, serial, nodeId, channel]).slice(0, 8), 16)
  return new ParticleRandom(seed).next()
}

/**
 * Owns per-source rate remainders and timed burst delivery for one generation.
 * Source chaining explicitly unions stable particle IDs. No legacy pool/RNG
 * sequence is changed; birth allocation and capacity are owned by the runtime.
 */
export class ParticleSourceKernel {
  private readonly accumulators = new Map<string, ParticleEmissionAccumulator>()
  private readonly bursts = new Set<string>()
  private readonly ordinals = new Map<string, number>()

  /** Emit in fixed stage order. Grid bursts enumerate exact cells in row-major
   * order at the authored birth time. A failed tick invalidates this runtime. */
  run(node: ParticleGraphNode, context: ParticleTickContext): void {
    const p = context.parameters(node)
    const grid = p.shape === 'grid'
    const inherited = context.input(node, 'particles')[0]
    if (inherited && inherited.kind !== 'particles') throw new Error('Invalid source set binding')
    let count = 0, firstOffset = 0, interval = 0
    const recorded = p.shape === 'recordedParticle' && p.recordingEventId ? context.environment.recordedEvent?.(node.id) : undefined
    if (p.shape === 'recordedParticle' && p.recordingEventId && !recorded) throw new Error(`${node.id}: recorded event is unavailable`)
    const scalar = (port: string, fallback: number) => {
      const value = context.input(node, port)[0]
      if (!value) return fallback
      if (value.kind !== 'scalar') throw new Error(`${node.id}.${port}: expected a scalar`)
      return value.value
    }
    if (node.kind === 'source.emitBurst') {
      const at = p.timeSeconds! + (recorded?.timeSeconds ?? 0)
      if (!this.bursts.has(node.id) && at >= context.start && at <= context.end) {
        count = grid ? p.gridColumns! * p.gridRows! : scalar('count', p.count!)
        firstOffset = at - context.start
        this.bursts.add(node.id)
      }
    } else {
      let accumulator = this.accumulators.get(node.id)
      if (!accumulator) { accumulator = new ParticleEmissionAccumulator(); this.accumulators.set(node.id, accumulator) }
      const capacity = context.program.source.settings.maxParticles - Array.from(context.particles.values()).filter(particle => particle.alive).length
      const schedule = accumulator.advance(scalar('rate', p.rate!), context.duration, capacity)
      count = schedule.count; firstOffset = schedule.firstOffsetSeconds; interval = schedule.intervalSeconds
    }
    if (!Number.isSafeInteger(count) || count < 0 || count > context.program.source.settings.maxParticles) throw new Error(`${node.id}: invalid burst count/capacity`)
    for (let index = 0; index < count; index++) {
      // The integral already admits only this interval's births; endpoint arithmetic can overshoot by one ULP.
      const time = Math.min(context.end, Math.max(context.start, context.start + firstOffset + index * interval))
      if (grid) {
        const local = sampleParticleGrid(index, p.position!, p.gridColumns!, p.gridRows!, p.gridSpacingX!, p.gridSpacingY!)
        context.spawn(node.id, context.environment.toWorld(local, time, true), time)
        continue
      }
      // Independent source sample ordinal: stable across physics/output FPS changes.
      const ordinal = (this.ordinals.get(node.id) ?? 0) + 1
      this.ordinals.set(node.id, ordinal)
      const serial = String(ordinal)
      const u = particleChannelRandom(context, serial, node.id, 'position-u'), v = particleChannelRandom(context, serial, node.id, 'position-v')
      const w = particleChannelRandom(context, serial, node.id, 'position-w')
      const attached = p.followSurface ? context.environment.bindLayerSurface?.(p.sourceLayerId!, p.boundary!, u, v, time) : undefined
      if (p.followSurface && !attached) throw new Error(`${node.id}: Follow Surface is unavailable in this environment`)
      const position = attached?.position ?? this.position(node, p, context, u, v, w, time)
      if (!position) continue
      const particle = context.spawn(node.id, position, time, undefined, recorded?.id)
      if (attached) particle.surface = attached
    }
    const ids = new Set(inherited?.kind === 'particles' ? inherited.ids : [])
    context.particles.forEach(particle => { if (particle.sourceNodeId === node.id || particle.spawnDepth > 0) ids.add(particle.particleId) })
    context.output(node, 'particles', { kind: 'particles', ids: Array.from(ids), version: `${context.tick}:${node.id}` })
  }

  /** Sample a supported local primitive or an explicitly prepared 2D source adapter. */
  private position(node: ParticleGraphNode, p: ParticleNodeParameters, context: ParticleTickContext, u: number, v: number, w: number, time: number): ParticleVector | undefined {
    const bound = context.environment.emitterPlacement?.sample(node.id, u, v, w)
    if (bound) return spatialAdd(bound, p.position!)
    if (p.shape === 'pointHelper') {
      const helper = context.environment.samplePointHelper?.(p.pointHelperId!)
      if (!helper) throw new Error(`${node.id}: Point Helper is unavailable`)
      return spatialAdd(helper, context.environment.toWorld(p.position!, time, false))
    }
    if (p.shape === 'recordedParticle') {
      if (!context.environment.recordedPosition) throw new Error(`${node.id}: recorded particle source is unavailable`)
      const position = context.environment.recordedPosition(node.id, time)
      return position && spatialAdd(position, context.environment.toWorld(p.position!, time, false))
    }
    if (node.kind === 'source.emitMesh' || p.shape === 'path') return spatialAdd(context.environment.sampleLayer(p.sourceLayerId!, p.boundary!, u, v, time), context.environment.toWorld(p.position!, time, false))
    const dimensions = context.program.dimensions, extent = p.extent!, angle = u * 2 * Math.PI
    let offset: ParticleVector = dimensions === 2 ? [0, 0] : [0, 0, 0]
    if (p.shape === 'rectangle') offset = [(u - 0.5) * extent[0], (v - 0.5) * extent[1]]
    if (p.shape === 'circle') offset = [Math.cos(angle) * Math.sqrt(v) * p.radius!, Math.sin(angle) * Math.sqrt(v) * p.radius!]
    if (p.shape === 'box' || p.shape === 'sphere') {
      offset = sampleParticleVolume(p.shape, [extent[0], extent[1], extent[2]!], p.radius!, u, v, w)
    }
    return context.environment.toWorld(spatialAdd(p.position!, offset), time, true)
  }
}
