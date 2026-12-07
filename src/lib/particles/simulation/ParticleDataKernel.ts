import { evalNumberGradient } from '../animation/LifeGradient'
import { spatialAdd as add, spatialScale as scale, spatialLength as length } from '@/lib/geometry/math/spatialVector'
import type { ParticleGraphNode, ParticleAttribute } from '../graph'
import type { ParticleVector } from '../inspection'
import { particleChannelRandom } from './ParticleSourceKernel'
import { runtimeParticleSet, runtimeSample } from './ParticleRuntimeTypes'
import { particleLifetimeRange } from './ParticleLifetimeRange'
import type { MutableSimulationParticle, ParticleTickContext, ParticleRuntimeValue, ParticleField } from './ParticleRuntimeTypes'

/** Scalar/vector-only input, rejecting accidental field sampling without a particle context. */
function uniform(value: ParticleRuntimeValue | undefined, fallback: number | ParticleVector): number | ParticleVector {
  if (!value) return fallback
  if (value.kind === 'scalar' || value.kind === 'vector') return value.value
  throw new Error('A uniform socket cannot implicitly sample a field')
}

/** Dynamic scalar inputs preserve the same nonnegative 1/s damping contract as serialized parameters. */
function dampingRate(value: number | ParticleVector, nodeId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${nodeId}: drag must be a finite nonnegative inverse-second rate`)
  return value
}

/**
 * Synchronous data/field/selection/attribute kernels for the shared particle
 * state owner. Attribute fields snapshot values at evaluation, rather than
 * retaining a mutable view that later writers could silently change. Geometry
 * and transform evaluation are supplied by the environment contract.
 */
export class ParticleDataKernel {
  /** Execute a validated node and publish its typed outputs into this tick only. */
  run(node: ParticleGraphNode, c: ParticleTickContext): void {
    const p = c.parameters(node), input = (port: string) => c.input(node, port)[0]
    const data = (port: string, fallback: number | ParticleVector) => uniform(input(port), fallback)
    const field = (role: ParticleField['role'], sample: ParticleField['sample']) => c.output(node, 'acceleration', { kind: 'field', role, sample })
    if (p.helperId) {
      const sample = c.environment.accelerationHelper?.(p.helperId)
      if (!sample) throw new Error(`Particle node ${node.id}: acceleration helper is unavailable.`)
      field('acceleration', particle => sample(particle.position))
      return
    }
    switch (node.kind) {
      case 'data.scalar': c.output(node, 'value', { kind: 'scalar', value: p.value as number }); return
      case 'data.vector': {
        const literal = p.value as ParticleVector
        const build = (particle?: MutableSimulationParticle): ParticleVector => {
          const axis = (index: number) => {
            const v = input(['x', 'y', 'z'][index])
            const result = v ? particle ? runtimeSample(v, particle, c.duration) : uniform(v, literal[index]!) : literal[index]!
            if (typeof result !== 'number') throw new Error(`${node.id}: vector component must be scalar`)
            return result
          }
          return c.program.dimensions === 2 ? [axis(0), axis(1)] : [axis(0), axis(1), axis(2)]
        }
        c.output(node, 'value', node.types?.sampling === 'particle' ? { kind: 'field', role: 'attribute', sample: particle => build(particle) } : { kind: 'vector', value: build() })
        return
      }
      case 'data.sampleCurve': {
        const stops = { stops: p.stops!.map(stop => ({ ...stop })) }
        const sample = (particle?: MutableSimulationParticle) => {
          const source = input('time'), time = source ? particle ? runtimeSample(source, particle, c.duration) : uniform(source, p.timeSeconds!) : p.timeSeconds!
          if (typeof time !== 'number') throw new Error(`${node.id}: curve time is not seconds`)
          return evalNumberGradient(stops, time / p.curveDurationSeconds!)
        }
        c.output(node, 'value', node.types?.sampling === 'particle' ? { kind: 'field', role: 'attribute', sample: particle => sample(particle) } : { kind: 'scalar', value: sample() })
        return
      }
      case 'data.transform': {
        const sample = (particle?: MutableSimulationParticle) => {
          const source = input('value')!, value = particle ? runtimeSample(source, particle, c.duration) : uniform(source, 0)
          if (typeof value === 'number') throw new Error(`${node.id}: transform expects an explicit vector`)
          const point = node.types?.unit === 'm', time = particle?.stateTimeSeconds ?? c.end
          return node.types?.space === 'emitter' ? c.environment.toLocal(value, time, point) : c.environment.toWorld(value, time, point)
        }
        c.output(node, 'value', node.types?.sampling === 'particle' ? { kind: 'field', role: 'attribute', sample: particle => sample(particle) } : { kind: 'vector', value: sample() })
        return
      }
      case 'field.gravity': field('acceleration', () => data('acceleration', p.acceleration!)); return
      case 'field.wind':
        if (node.types?.windMode !== 'targetVelocity') field('acceleration', () => data('acceleration', p.acceleration!))
        else field('damping', (particle, h) => {
          const target = data('velocity', p.velocity!) as ParticleVector, gamma = dampingRate(data('drag', p.drag!), node.id)
          return h ? scale(add(target, scale(particle.velocity, -1)), -Math.expm1(-gamma * h) / h) : scale(target, 0)
        })
        return
      case 'field.drag': field('damping', (particle, h) => h ? scale(particle.velocity, Math.expm1(-dampingRate(data('drag', p.drag!), node.id) * h) / h) : scale(particle.velocity, 0)); return
    }
    const set = runtimeParticleSet(c, node)
    if (node.kind === 'output.distanceToPoint') {
      c.output(node, 'particles', set)
      return
    }
    const particles = set.ids.map(id => c.particles.get(id)!).filter(Boolean)
    switch (node.kind) {
      case 'state.initialize': {
        const [minimum, maximum] = particleLifetimeRange(p, node.id)
        for (const particle of particles) if (particle.bornTick === c.tick && particle.spawnDepth === 0) {
          const jitter = p.velocityJitter!, velocity = p.velocity!
          const axis = (i: number) => velocity[i]! + (particleChannelRandom(c, particle.particleId, node.id, `velocity-${i}`) * 2 - 1) * jitter[i]!
          particle.velocity = c.program.dimensions === 2 ? [axis(0), axis(1)] : [axis(0), axis(1), axis(2)]
          particle.lifetimeSeconds = minimum === maximum ? minimum
            : minimum + (maximum - minimum) * particleChannelRandom(c, particle.particleId, node.id, 'lifetime')
          particle.radiusMeters = p.radiusMeters!; particle.group = p.group!
        }
        break
      }
      case 'state.setLifetime': {
        const seconds = data('lifetime', p.lifetimeSeconds!)
        if (typeof seconds !== 'number' || seconds <= 0) throw new Error(`${node.id}: invalid lifetime seconds`)
        particles.filter(particle => particle.bornTick === c.tick && particle.spawnDepth === 0).forEach(particle => { particle.lifetimeSeconds = seconds })
        break
      }
      case 'state.readAttribute': {
        const values = new Map(particles.map(particle => [particle.particleId, this.attribute(particle, node.types?.attribute ?? 'position', node.types?.space === 'emitter', c)]))
        c.output(node, 'value', { kind: 'field', role: 'attribute', sample: particle => {
          const value = values.get(particle.particleId)
          if (value === undefined) throw new Error(`${node.id}: attribute field sampled outside its particle set`)
          return value
        } })
        return
      }
      case 'state.writeAttribute': {
        const mask = input('mask'), value = input('value')
        if (mask && (mask.kind !== 'mask' || mask.ownerVersion !== set.version)) throw new Error(`${node.id}: stale selection mask`)
        for (const particle of particles) if (!mask || mask.kind === 'mask' && mask.ids.has(particle.particleId)) {
          const sampled = value ? runtimeSample(value, particle, c.duration) : p.value!
          this.write(particle, node, sampled, p.operation === 'add', c)
        }
        break
      }
      case 'select.group': case 'select.attribute': {
        const ids = new Set(particles.filter(particle => {
          if (node.kind === 'select.group') return particle.group === p.group
          const raw = this.attribute(particle, node.types?.attribute ?? 'position', node.types?.space === 'emitter', c)
          const value = typeof raw === 'number' ? raw : p.component === 'magnitude' ? length(raw) : raw[['x', 'y', 'z'].indexOf(p.component!)]!
          const thresholdRaw = input('threshold'), thresholdValue = thresholdRaw ? runtimeSample(thresholdRaw, particle, c.duration) : p.threshold!
          const threshold = typeof thresholdValue === 'number' ? thresholdValue : p.component === 'magnitude' ? length(thresholdValue) : thresholdValue[['x', 'y', 'z'].indexOf(p.component!)]!
          return p.operator === 'lt' ? value < threshold : p.operator === 'lte' ? value <= threshold : p.operator === 'gt' ? value > threshold : p.operator === 'gte' ? value >= threshold : value === threshold
        }).map(particle => particle.particleId))
        c.output(node, 'mask', { kind: 'mask', ids, ownerVersion: set.version }); return
      }
      case 'state.ageAndKill':
        for (const particle of particles) {
          if (particle.alive && c.end >= particle.birthTimeSeconds + particle.lifetimeSeconds) {
            particle.alive = false; particle.deathTimeSeconds = Math.max(c.start, particle.birthTimeSeconds + particle.lifetimeSeconds)
            c.emit({ type: 'death', particleId: particle.particleId, parentParticleId: particle.parentParticleId, sourceEventId: null,
              nodeId: node.id, timeSeconds: particle.deathTimeSeconds, colliderId: null, reason: 'lifetime', position: particle.position })
          }
          particle.ageSeconds = (particle.deathTimeSeconds ?? c.end) - particle.birthTimeSeconds
        }
        c.output(node, 'events', { kind: 'events', events: c.events.filter(event => event.type === 'birth' || event.type === 'death') })
        break
      case 'output.particles': case 'output.debug': return
      default: throw new Error(`Missing particle data kernel: ${node.kind}`)
    }
    c.output(node, 'particles', { ...set, version: `${c.tick}:${node.id}` })
  }

  /** Snapshot one supported attribute; size is particle diameter in metres. */
  private attribute(p: MutableSimulationParticle, attribute: ParticleAttribute, local: boolean, c: ParticleTickContext): number | ParticleVector {
    if (attribute === 'position') return local ? c.environment.toLocal(p.position, p.stateTimeSeconds, true) : scale(p.position, 1)
    if (attribute === 'velocity') return local ? c.environment.localVelocity(p.position, p.velocity, p.stateTimeSeconds) : scale(p.velocity, 1)
    return attribute === 'age' ? p.ageSeconds : attribute === 'lifetime' ? p.lifetimeSeconds : p.radiusMeters * 2
  }

  /** Apply a validated patch in its declared space; invalid physical scalars stop the tick. */
  private write(p: MutableSimulationParticle, node: ParticleGraphNode, value: number | ParticleVector, additive: boolean, c: ParticleTickContext): void {
    const attribute = node.types?.attribute ?? 'position', local = node.types?.space === 'emitter'
    const current = this.attribute(p, attribute, local, c)
    if (typeof current === 'number' && typeof value === 'number') {
      const next = additive ? current + value : value
      if (!Number.isFinite(next) || next < 0 || attribute !== 'age' && next === 0) throw new Error(`${node.id}: invalid physical attribute value`)
      if (attribute === 'age') { p.birthTimeSeconds = c.start - next; p.ageSeconds = next }
      else if (attribute === 'lifetime') p.lifetimeSeconds = next
      else p.radiusMeters = next / 2
    } else if (typeof current !== 'number' && typeof value !== 'number') {
      const next = additive ? add(current, value) : value
      if (attribute === 'position') p.position = local ? c.environment.toWorld(next, p.stateTimeSeconds, true) : next
      else p.velocity = local ? c.environment.worldVelocity(c.environment.toLocal(p.position, p.stateTimeSeconds, true), next, p.stateTimeSeconds) : next
    } else throw new Error(`${node.id}: incompatible attribute patch`)
  }
}
