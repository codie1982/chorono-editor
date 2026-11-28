import type { ParticleEvent } from './ParticleMeasurement'

/**
 * Canonical event order: exact simulation time, tick/substep, decimal particle
 * serial, lifecycle phase, then stable event ID. Comparator is pure; callers
 * use standard stable Array.sort on owned copies. Distinct tied IDs stay
 * deterministic without interpreting a buffer index as particle identity.
 */
export function compareParticleEvents(a: ParticleEvent, b: ParticleEvent): number {
  const phase = ['birth', 'contact-begin', 'hit', 'contact-end', 'death']
  return a.timeSeconds - b.timeSeconds || a.tick - b.tick || a.substep - b.substep
    || a.particleId.length - b.particleId.length || (a.particleId < b.particleId ? -1 : a.particleId > b.particleId ? 1 : 0)
    || phase.indexOf(a.type) - phase.indexOf(b.type) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
