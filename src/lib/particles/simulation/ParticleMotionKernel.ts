import { spatialAdd as add, spatialScale as scale, spatialSubtract as sub } from '@/lib/geometry/math/spatialVector'
import { ParticleCollisionQuery } from '../collision/ParticleCollisionQuery'
import { ParticleSurfaceQuery } from '../collision/ParticleSurfaceQuery'
import { resolveParticleContact } from '../collision/resolveParticleContact'
import type { ParticleColliderMotion, ParticleSweepHit } from '../collision/ParticleCollider'
import type { ParticleGraphNode } from '../graph'
import type { ParticleEvent, ParticleHit, ParticleVector } from '../inspection'
import { runtimeParticleSet } from './ParticleRuntimeTypes'
import type { MutableSimulationParticle, ParticleTickContext, ParticleField } from './ParticleRuntimeTypes'

/**
 * Fixed-step motion/query/response kernels under one runtime's authority.
 * Semi-implicit Euler applies summed acceleration, then explicitly ordered
 * exponential damping, then position (handbook pp.27–28). Swept responses
 * consume the remaining active lifetime interval; contact caps fail visibly.
 */
export class ParticleMotionKernel {
  private readonly query = new ParticleCollisionQuery()
  private readonly surface = new ParticleSurfaceQuery()
  private motions: readonly ParticleColliderMotion[] = []
  private readonly contactMargins = new Map<string, number>()

  /** Prepare the immutable collider interval once per tick, including hidden active objects. */
  begin(c: ParticleTickContext): void { this.motions = c.environment.colliders(c.start, c.end) }

  /** Execute one validated motion node. The query output is read-only until a resolve node applies it. */
  run(node: ParticleGraphNode, c: ParticleTickContext): void {
    const set = runtimeParticleSet(c, node), params = c.program.source.asset.parameters[node.id]
    const particles = set.ids.map(id => c.particles.get(id)!).filter(particle => particle?.alive)
    if (node.kind === 'solve.integrate') {
      const fields = c.input(node, 'acceleration').map(value => {
        if (value.kind !== 'field') throw new Error(`${node.id}: acceleration must be an explicit field`)
        return value
      })
      for (const p of particles) {
        p.previousPosition = p.position; p.activeStart = Math.max(c.start, p.birthTimeSeconds)
        p.activeEnd = Math.max(p.activeStart, Math.min(c.end, p.birthTimeSeconds + p.lifetimeSeconds))
        const h = p.activeEnd - p.activeStart
        if (p.surface) {
          p.previousPosition = p.stateTimeSeconds === p.activeStart ? p.proposedPosition : p.surface.at(p.activeStart)
          const next = p.surface.at(p.activeEnd)
          p.velocity = h > 0 ? scale(sub(next, p.previousPosition), 1 / h) : scale(p.velocity, 0)
          p.proposedPosition = p.position = next; p.stateTimeSeconds = p.activeEnd
          continue
        }
        let acceleration: ParticleVector = scale(p.velocity, 0)
        for (const field of fields.filter(f => f.role !== 'damping')) acceleration = add(acceleration, this.sample(field, p, h))
        p.velocity = add(p.velocity, scale(acceleration, h))
        for (const field of fields.filter(f => f.role === 'damping')) p.velocity = add(p.velocity, scale(this.sample(field, p, h), h))
        p.proposedPosition = add(p.position, scale(p.velocity, h)); p.position = p.proposedPosition; p.stateTimeSeconds = p.activeEnd
      }
    } else if (node.kind === 'solve.queryCollision') {
      const candidates = new Map<string, ParticleSweepHit>(), events: ParticleEvent[] = []
      const motions = params.colliderIds!.length ? this.motions.filter(m => params.colliderIds!.includes(m.id)) : this.motions
      for (const p of particles) if (!p.surface && p.activeEnd > p.activeStart) {
        const hit = this.query.first(p.previousPosition, p.proposedPosition, p.radiusMeters, 0, motions,
          (p.activeStart - c.start) / c.duration, (p.activeEnd - c.start) / c.duration)
        if (hit) {
          candidates.set(p.particleId, hit)
          const time = p.activeStart + hit.fraction * (p.activeEnd - p.activeStart)
          const event = this.record(node.id, p, hit, time, p.velocity, p.velocity, 'query-only', c)
          if (event) events.push(event)
        }
      }
      c.output(node, 'events', { kind: 'events', get events() { return c.events.filter(event => event.colliderId !== null && motions.some(m => m.id === event.colliderId)) }, candidates, motions }); return
    } else if (node.kind === 'solve.resolveCollision') {
      const stream = c.input(node, 'events')[0]
      if (!stream || stream.kind !== 'events' || !stream.candidates) throw new Error(`${node.id}: resolve requires a query collision stream`)
      for (const p of particles) {
        if (!stream.candidates.has(p.particleId)) continue
        let position = p.previousPosition, time = p.activeStart, velocity = p.velocity, contacts = 0
        const end = p.activeEnd
        while (time < end) {
          const candidate = add(position, scale(velocity, end - time))
          const hit = this.query.first(position, candidate, p.radiusMeters, 0, stream.motions ?? this.motions,
            (time - c.start) / c.duration, (end - c.start) / c.duration)
          if (!hit) { position = candidate; break }
          if (++contacts > params.maxContacts!) throw new Error(`${node.id}: particle contact budget exceeded`)
          time += (end - time) * hit.fraction
          const colliderVelocity = c.duration ? scale(hit.displacement, 1 / c.duration) : scale(velocity, 0)
          const response = resolveParticleContact(velocity, colliderVelocity, hit.normal, params.response === 'slide' ? 0 : params.restitution!, params.friction!)
          const event = this.record(node.id, p, hit, time, velocity, response.velocity, params.response!, c)
          this.contactMargins.set(`${p.particleId}:${hit.collider.id}`, params.skinMeters!)
          position = add(hit.point, scale(hit.normal, p.radiusMeters + hit.collider.thicknessMeters / 2 + params.skinMeters! + 1e-8))
          velocity = response.velocity
          if (params.response === 'kill') {
            p.alive = false; p.deathTimeSeconds = time; p.stateTimeSeconds = time
            c.emit({ type: 'death', particleId: p.particleId, parentParticleId: p.parentParticleId, sourceEventId: event?.id ?? null,
              nodeId: node.id, timeSeconds: time, colliderId: hit.collider.id, reason: 'collision', position })
            break
          }
        }
        p.position = position; p.velocity = velocity
      }
    } else throw new Error(`Missing particle motion kernel: ${node.kind}`)
    c.output(node, 'particles', { ...set, version: `${c.tick}:${node.id}` })
  }

  /** End persistent contacts only on actual separation/death, so resting hits do not count every frame. */
  finish(c: ParticleTickContext): void {
    c.contacts.forEach((contacts, id) => {
      const particle = c.particles.get(id)
      for (const colliderId of Array.from(contacts)) {
        const collider = this.motions.find(m => m.id === colliderId)
        const key = `${id}:${colliderId}`
        const separated = !particle?.alive || !collider || this.surface.sample(collider, particle.position, 1).distance > particle.radiusMeters + collider.thicknessMeters / 2 + (this.contactMargins.get(key) ?? 0) + 1e-7
        if (separated) {
          contacts.delete(colliderId)
          this.contactMargins.delete(key)
          if (particle) c.emit({ type: 'contact-end', particleId: id, parentParticleId: particle.parentParticleId,
            sourceEventId: null, nodeId: 'contacts', timeSeconds: particle.deathTimeSeconds ?? c.end, colliderId,
            reason: particle.alive ? 'separated' : 'death', position: particle.position })
        }
      }
      if (!contacts.size) c.contacts.delete(id)
    })
  }

  /** Sample acceleration in m/s²; damping fields encode the explicit effective exponential step term. */
  private sample(field: ParticleField, p: MutableSimulationParticle, h: number): ParticleVector {
    const value = field.sample(p, h)
    if (typeof value === 'number') throw new Error('A scalar field cannot silently broadcast to acceleration')
    return value
  }

  /** Publish one deduplicated per-particle/collider/tick contact; resolve upgrades its query-only response. */
  private record(nodeId: string, p: MutableSimulationParticle, hit: ParticleSweepHit, time: number, incoming: ParticleVector, outgoing: ParticleVector,
    decision: ParticleHit['decision'], c: ParticleTickContext): ParticleEvent | undefined {
    let contacts = c.contacts.get(p.particleId)
    if (!contacts) { contacts = new Set(); c.contacts.set(p.particleId, contacts) }
    const id = `hit:${c.tick}:${p.particleId}:${hit.collider.id}`, prior = c.events.find(e => e.id === id)
    if (contacts.has(hit.collider.id) && !prior) return undefined
    if (!contacts.has(hit.collider.id)) {
      if (contacts.size >= 8) throw new Error('Particle persistent contact capacity exceeded')
      contacts.add(hit.collider.id); p.hitCount++
      c.emit({ type: 'contact-begin', particleId: p.particleId, parentParticleId: p.parentParticleId, sourceEventId: null,
        nodeId, timeSeconds: time, colliderId: hit.collider.id, reason: null, position: add(hit.point, scale(hit.normal, hit.collider.thicknessMeters / 2)) })
    }
    const event = prior ?? c.emit({ id, type: 'hit', particleId: p.particleId, parentParticleId: p.parentParticleId, sourceEventId: null,
      nodeId, timeSeconds: time, colliderId: hit.collider.id, reason: null })
    const cv = c.duration ? scale(hit.displacement, 1 / c.duration) : scale(incoming, 0)
    const record: ParticleHit = { id, eventId: event.id, particleId: p.particleId, targetObjectId: hit.collider.objectId,
      colliderId: hit.collider.id, contactId: `${p.particleId}:${hit.collider.id}`, hitIndex: p.hitCount, tick: c.tick, substep: 0,
      timeSeconds: time, toiSeconds: time - c.start, point: add(hit.point, scale(hit.normal, hit.collider.thicknessMeters / 2)), normal: hit.normal,
      incomingRelativeVelocity: sub(incoming, cv), outgoingRelativeVelocity: sub(outgoing, cv), decision,
      impulse: { status: 'unavailable', reason: 'massless-vfx' } }
    const index = c.hits.findIndex(h => h.id === id)
    if (index < 0) c.hits.push(record)
    else c.hits[index] = record
    return event
  }
}
