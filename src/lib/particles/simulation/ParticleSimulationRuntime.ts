import { SimulationClock } from '@/lib/simulation/SimulationClock'
import type { ResourceAllocator, ResourceReservation } from '@/lib/resources/budget/types'
import { evaluatedParticleSourceHash } from './ParticleSourceIdentity'
import { spatialScale } from '@/lib/geometry/math/spatialVector'
import type { ParticleGraphNode } from '../graph'
import type { ParticleMeasurementFrame, ParticleRecordingIdentity, ParticleVector, ParticleEvent, ParticleHit } from '../inspection'
import { validateParticleMeasurementFrame } from '../inspection'
import { compareParticleEvents } from '../inspection/particleEventOrder'
import type { ParticleNodeParameters } from './ParticleSimulationSource'
import type { ParticleProgram } from './ParticleProgramCompiler'
import type { ParticleTickContext, MutableSimulationParticle, ParticleRuntimeValue, ParticleSimulationEnvironment } from './ParticleRuntimeTypes'
import { ParticleSourceKernel } from './ParticleSourceKernel'
import { ParticleDataKernel } from './ParticleDataKernel'
import { ParticleMotionKernel } from './ParticleMotionKernel'
import { ParticleEventKernel } from './ParticleEventKernel'

interface DeferredBirth { sourceNodeId: string; position: ParticleVector; parent: MutableSimulationParticle; event: ParticleEvent; params: ParticleNodeParameters }

/**
 * One bounded CPU solver authority for a single system/generation. Owns state,
 * source accumulators and next-tick births; shares the existing SimulationClock
 * and ResourceBudget contracts. It creates no job queue and writes no scene.
 * A failed tick publishes nothing: the last complete frame remains readable,
 * and this runtime cannot advance again. Rewind is replay or capture playback,
 * never a negative time step. dispose releases all transient storage/charges.
 */
export class ParticleSimulationRuntime {
  readonly clock: SimulationClock
  readonly identity: ParticleRecordingIdentity
  private readonly particles = new Map<string, MutableSimulationParticle>()
  private readonly contacts = new Map<string, Set<string>>()
  private readonly sourceKernel = new ParticleSourceKernel()
  private readonly dataKernel = new ParticleDataKernel()
  private readonly motionKernel = new ParticleMotionKernel()
  private readonly eventKernel = new ParticleEventKernel()
  private readonly reservation: ResourceReservation
  private readonly nodes: ReadonlyMap<string, ParticleGraphNode>
  private pending: DeferredBirth[] = []
  private serial = 0
  private tick = -1
  private failed = false
  private disposed = false
  private lastFrame!: ParticleMeasurementFrame

  constructor(private readonly program: ParticleProgram, private readonly environment: ParticleSimulationEnvironment, budget: ResourceAllocator,
    generation = program.source.instance.generation, systemInstanceId = program.source.instance.id) {
    const { settings, instance } = program.source
    this.clock = new SimulationClock({ durationMs: settings.durationSeconds * 1000, stepHz: settings.stepHz, sampleFps: settings.stepHz })
    if (!Number.isSafeInteger(generation) || generation < 0 || generation > 0xffffffff) throw new Error('Particle generation exhausted')
    const ticket = budget.reserve('preview', settings.maxParticles * 4096 + settings.maxEventsPerTick * 1024 + 65536)
    if (!ticket) throw new Error('Particle runtime memory admission refused')
    this.reservation = ticket; ticket.commit()
    this.nodes = new Map(program.source.asset.topology.nodes.map(node => [node.id, node]))
    this.identity = { schemaVersion: 1, systemInstanceId, generation,
      sourceHash: evaluatedParticleSourceHash(program.sourceHash, environment.dependencyHash),
      originTimeMs: environment.originTimeMs ?? 0, seed: instance.seed, kernel: 'basic-particles-v1', backend: 'cpu-reference-v1', spatialMode: program.source.asset.topology.spatialMode,
      units: { length: 'm', time: 's', velocity: 'm/s' }, stepHz: settings.stepHz }
    try { this.evaluateTick(0) } catch (error) { this.dispose(); throw error }
  }

  /** Owned exact current frame; caller owns any retained copies/capture storage. */
  getFrame(): ParticleMeasurementFrame {
    if (this.disposed) throw new Error('Particle runtime is disposed')
    return structuredClone(this.lastFrame)
  }

  /** Advance exactly one fixed step. Failure preserves the last published frame and stops this generation. */
  step(): ParticleMeasurementFrame {
    if (this.disposed || this.failed) throw new Error('Particle runtime is stopped/disposed')
    if (this.tick >= this.clock.totalTicks) return this.getFrame()
    try { this.evaluateTick(this.tick + 1) } catch (error) { this.failed = true; throw error }
    return this.getFrame()
  }

  /** Forward deterministic evaluation only; the owner handles seek via recorded frames/replay. */
  advanceToTick(tick: number, signal?: AbortSignal): ParticleMeasurementFrame {
    if (!Number.isSafeInteger(tick) || tick < this.tick || tick > this.clock.totalTicks) throw new Error('Particle target tick requires bounded forward time')
    while (this.tick < tick) {
      if (signal?.aborted) throw new Error('Particle simulation cancelled')
      this.step()
    }
    return this.getFrame()
  }

  /** Clear owned state before releasing its charge; already returned owned snapshots remain caller-owned. */
  dispose(): void {
    this.particles.clear(); this.contacts.clear(); this.pending = []; this.disposed = true; this.reservation.release()
  }

  /** Run one whole tick transaction in stable compiled order, then validate and publish the owned snapshot. */
  private evaluateTick(tick: number): void {
    const start = Math.max(0, tick - 1) / this.clock.stepHz, end = tick / this.clock.stepHz, duration = end - start
    this.particles.forEach((p, id) => { if (!p.alive) this.particles.delete(id) })
    const outputs = new Map<string, ParticleRuntimeValue>(), events: ParticleEvent[] = [], hits: ParticleHit[] = [], eventIds = new Map<string, ParticleEvent>()
    const sampled = this.environment.sampleParameters?.(start)
    let eventSerial = 0
    const context: ParticleTickContext = {
      program: this.program, environment: this.environment, particles: this.particles, tick, start, end, duration,
      generation: this.identity.generation, events, hits, contacts: this.contacts,
      parameters: node => sampled?.get(node.id) ?? this.program.source.asset.parameters[node.id],
      input: (node, port) => this.program.source.asset.topology.links.filter(link => link.to.node === node.id && link.to.port === port)
        .sort((a, b) => a.from.node < b.from.node ? -1 : a.from.node > b.from.node ? 1 : 0).map(link => {
          const value = outputs.get(`${link.from.node}:${link.from.port}`)
          if (!value) throw new Error(`${node.id}.${port}: upstream output is unavailable`)
          return value
        }),
      output: (node, port, value) => { outputs.set(`${node.id}:${port}`, value) },
      spawn: (sourceNodeId, position, time, template, recordedEventId) => this.spawn(sourceNodeId, position, time, tick, context, template, recordedEventId),
      emit: raw => {
        const id = raw.id ?? `event:${this.identity.generation}:${tick}:${++eventSerial}`
        const previous = eventIds.get(id)
        if (previous) return previous
        if (events.length >= this.program.source.settings.maxEventsPerTick) throw new Error('Particle event capacity exceeded')
        const event: ParticleEvent = { ...raw, id, tick, substep: 0 }
        events.push(event); eventIds.set(id, event); return event
      },
      deferBirth: (sourceNodeId, position, parent, event, params) => {
        if (this.pending.length >= this.program.source.settings.maxParticles) throw new Error('Particle next-tick spawn capacity exceeded')
        this.pending.push({ sourceNodeId, position: spatialScale(position, 1), parent, event, params })
      },
    }
    const deferred = this.pending; this.pending = []
    for (const birth of deferred) context.spawn(birth.sourceNodeId, birth.position, start, birth)
    this.motionKernel.begin(context)
    const lifecycleEnd = Math.max(...this.program.nodeOrder.map((id, index) => this.nodes.get(id)!.kind.startsWith('solve.') || this.nodes.get(id)!.kind === 'state.ageAndKill' ? index : -1))
    let contactsFinished = false
    for (let index = 0; index < this.program.nodeOrder.length; index++) {
      if (!contactsFinished && index > lifecycleEnd) { this.motionKernel.finish(context); contactsFinished = true }
      const id = this.program.nodeOrder[index]
      const node = this.nodes.get(id)!
      if (node.kind.startsWith('source.')) this.sourceKernel.run(node, context)
      else if (node.kind.startsWith('solve.')) this.motionKernel.run(node, context)
      else if (node.kind.startsWith('event.')) this.eventKernel.run(node, context)
      else this.dataKernel.run(node, context)
    }
    if (!contactsFinished) this.motionKernel.finish(context)
    const records = Array.from(this.particles.values()).map(p => {
      const { sourceNodeId: _source, bornTick: _born, previousPosition: _previous, proposedPosition: _proposed,
        activeStart: _start, activeEnd: _end, stateTimeSeconds: _stateTime, surface: _surface, ...record } = p
      return { ...record, localPosition: this.environment.toLocal(p.position, p.stateTimeSeconds, true),
        localVelocity: this.environment.localVelocity(p.position, p.velocity, p.stateTimeSeconds) }
    })
    const frame: ParticleMeasurementFrame = { identity: this.identity, snapshotId: `${this.identity.sourceHash}:${this.identity.generation}:${tick}`,
      tick, timeSeconds: end, particles: records, events: [...events].sort(compareParticleEvents), hits }
    validateParticleMeasurementFrame(frame)
    this.lastFrame = structuredClone(frame); this.tick = tick
  }

  /** Allocate a stable birth serial; secondary templates preserve lineage and are never initialized twice. */
  private spawn(sourceNodeId: string, position: ParticleVector, time: number, tick: number, c: ParticleTickContext,
    template?: { parent: MutableSimulationParticle; event: ParticleEvent; params: ParticleNodeParameters }, recordedEventId?: string): MutableSimulationParticle {
    if (Array.from(this.particles.values()).filter(p => p.alive).length >= this.program.source.settings.maxParticles || this.serial >= Number.MAX_SAFE_INTEGER) throw new Error('Particle birth capacity/identity exhausted')
    const zero = spatialScale(position, 0), params = template?.params
    const p: MutableSimulationParticle = { systemInstanceId: this.identity.systemInstanceId, generation: this.identity.generation,
      particleId: String(++this.serial), birthTimeSeconds: time, deathTimeSeconds: null, ageSeconds: 0, lifetimeSeconds: params?.lifetimeSeconds ?? 3,
      alive: true, position, velocity: params?.velocity ?? zero, localPosition: zero, localVelocity: zero, radiusMeters: params?.radiusMeters ?? 0.02,
      group: params?.group ?? 'main', spawnDepth: template ? template.parent.spawnDepth + 1 : 0, parentParticleId: template?.parent.particleId ?? null,
      hitCount: 0, sourceNodeId, bornTick: tick, previousPosition: position, proposedPosition: position, activeStart: time, activeEnd: time, stateTimeSeconds: time }
    this.particles.set(p.particleId, p)
    c.emit({ type: 'birth', particleId: p.particleId, parentParticleId: p.parentParticleId, sourceEventId: template?.event.id ?? recordedEventId ?? null,
      nodeId: sourceNodeId, timeSeconds: time, colliderId: null, reason: template ? 'secondary' : 'source', position })
    return p
  }
}
