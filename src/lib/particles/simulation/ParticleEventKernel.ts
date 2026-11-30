import { spatialAdd as add, spatialScale as scale } from '@/lib/geometry/math/spatialVector'
import { compareParticleEvents } from '../inspection/particleEventOrder'
import type { ParticleGraphNode } from '../graph'
import type { ParticleTickContext } from './ParticleRuntimeTypes'

/**
 * Bounded event filtering and next-tick secondary emission. Deduplication is
 * per node/event ID; cooldown is per node/particle/collider. Old entries expire
 * explicitly and the remaining table has a hard reference-profile bound.
 * No births can recursively enter the current solver tick.
 */
export class ParticleEventKernel {
  private readonly delivered = new Map<string, number>()
  private readonly cooldown = new Map<string, number>()

  /** Execute one validated event node; streams remain immutable and ordered. */
  run(node: ParticleGraphNode, c: ParticleTickContext): void {
    const p = c.program.source.asset.parameters[node.id], stream = c.input(node, 'events')[0]
    if (!stream || stream.kind !== 'events') throw new Error(`${node.id}: missing event stream`)
    if (node.kind === 'event.filter') {
      const events = stream.events.filter(event => (!p.eventTypes!.length || p.eventTypes!.includes(event.type))
        && (!p.colliderIds!.length || event.colliderId !== null && p.colliderIds!.includes(event.colliderId)))
      const ids = new Set(events.map(event => event.particleId))
      c.output(node, 'events', { ...stream, events, candidates: stream.candidates && new Map(Array.from(stream.candidates).filter(([id]) => ids.has(id))) })
      return
    }
    if (node.kind !== 'event.spawn') throw new Error(`Missing particle event kernel: ${node.kind}`)
    this.delivered.forEach((tick, key) => { if (tick < c.tick - 1) this.delivered.delete(key) })
    this.cooldown.forEach((until, key) => { if (until <= c.tick) this.cooldown.delete(key) })
    for (const event of [...stream.events].sort(compareParticleEvents)) {
      if (event.tick !== c.tick) throw new Error(`${node.id}: stale event delivery`)
      const parent = c.particles.get(event.particleId), key = `${node.id}:${event.id}`
      const contact = `${node.id}:${event.particleId}:${event.colliderId ?? event.type}`
      if (!parent || parent.spawnDepth >= p.maxDepth! || !p.count || this.delivered.has(key) || this.cooldown.has(contact)) continue
      if (this.delivered.size + this.cooldown.size >= c.program.source.settings.maxParticles * 16) throw new Error(`${node.id}: event dedup/cooldown capacity exceeded`)
      const hit = c.hits.find(hit => hit.eventId === event.id)
      const position = hit ? add(hit.point, scale(hit.normal, p.radiusMeters! + 1e-5)) : event.type === 'birth' ? parent.previousPosition : parent.position
      for (let i = 0; i < p.count; i++) c.deferBirth(parent.sourceNodeId, position, parent, event, p)
      this.delivered.set(key, c.tick); this.cooldown.set(contact, c.tick + p.cooldownTicks!)
    }
    c.output(node, 'nextTickBirths', { kind: 'events', events: [] })
  }
}
