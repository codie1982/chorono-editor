import { measureJson } from '@/lib/format/json'
import type { ParticleMeasurementFrame, ParticleVector } from './ParticleMeasurement'

/** Hard reference-profile limits bound validation before iterating untrusted records. */
export const PARTICLE_REFERENCE_LIMITS = {
  maxParticles: 4096, maxEventsPerTick: 32768, maxContactsPerParticle: 8,
  maxCaptureBytes: 64 * 1024 ** 2, maxCaptureEvents: 1_000_000, maxTicks: 36000,
} as const

/** Accept canonical positive uint64 decimal serials without converting them to Number. */
export function validParticleSerial(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value)
    && (value.length < 20 || value <= '18446744073709551615')
}

/** Finite matching vector dimensionality; a 3D normal cannot be silently read as Vec2. */
function vector(value: unknown, dimensions: number): value is ParticleVector {
  return Array.isArray(value) && value.length === dimensions && value.every(Number.isFinite)
}

/**
 * Validate a bounded owned measurement frame before capture/export/import.
 * Reject non-finite data, duplicate IDs, mixed generations/times, invalid
 * unit normals and dangling event/hit relationships. No mutation or coercion.
 * Plain-JSON preflight rejects accessors, cycles and native resource handles.
 */
export function validateParticleMeasurementFrame(value: unknown): asserts value is ParticleMeasurementFrame {
  measureJson(value, { maxBytes: 16 * 1024 ** 2, maxChars: 16 * 1024 ** 2, maxNodes: 1_000_000 })
  const f = value as ParticleMeasurementFrame, i = f?.identity
  const integer = (n: number) => Number.isSafeInteger(n) && n >= 0
  const time = (n: number) => Number.isFinite(n) && n >= 0
  const text = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 256
  if (!i || i.schemaVersion !== 1 || !text(i.systemInstanceId) || !text(i.sourceHash)
    || !integer(i.generation) || i.generation > 0xffffffff || !integer(i.seed) || i.seed > 0xffffffff
    || i.kernel !== 'basic-particles-v1' || i.backend !== 'cpu-reference-v1'
    || !['plane2d', 'world3d'].includes(i.spatialMode) || i.units?.length !== 'm' || i.units?.time !== 's' || i.units?.velocity !== 'm/s'
    || i.originTimeMs !== undefined && !Number.isFinite(i.originTimeMs)
    || !integer(i.stepHz) || i.stepHz < 1 || i.stepHz > 240 || !integer(f.tick) || f.tick > PARTICLE_REFERENCE_LIMITS.maxTicks
    || !text(f.snapshotId) || !time(f.timeSeconds) || Math.abs(f.timeSeconds - f.tick / i.stepHz) > 1e-10
    || !Array.isArray(f.particles) || f.particles.length > PARTICLE_REFERENCE_LIMITS.maxParticles * 2
    || !Array.isArray(f.events) || f.events.length > PARTICLE_REFERENCE_LIMITS.maxEventsPerTick
    || !Array.isArray(f.hits) || f.hits.length > PARTICLE_REFERENCE_LIMITS.maxEventsPerTick) throw new Error('Invalid particle frame identity, time or capacity')
  const dimensions = i.spatialMode === 'plane2d' ? 2 : 3, ids = new Set<string>(), eventIds = new Map<string, ParticleMeasurementFrame['events'][number]>(), hitIds = new Set<string>()
  for (const p of f.particles) {
    if (!p || !validParticleSerial(p.particleId) || ids.has(p.particleId) || p.systemInstanceId !== i.systemInstanceId || p.generation !== i.generation
      || ![p.position, p.velocity, p.localPosition, p.localVelocity].every(v => vector(v, dimensions))
      || ![p.birthTimeSeconds, p.ageSeconds, p.lifetimeSeconds, p.radiusMeters].every(time) || p.radiusMeters <= 0 || p.lifetimeSeconds <= 0
      || p.birthTimeSeconds > f.timeSeconds || Math.abs(p.ageSeconds - (f.timeSeconds - p.birthTimeSeconds)) > 1 / i.stepHz + 1e-10
      || typeof p.alive !== 'boolean' || (p.alive ? p.deathTimeSeconds !== null : !time(p.deathTimeSeconds!))
      || !integer(p.spawnDepth) || !integer(p.hitCount) || typeof p.group !== 'string' || p.group.length > 96
      || p.parentParticleId !== null && !validParticleSerial(p.parentParticleId)) throw new Error('Invalid particle state or duplicate identity')
    ids.add(p.particleId)
  }
  const validEventTime = (record: { tick: number; substep: number; timeSeconds: number }) => record.tick === f.tick
    && integer(record.substep) && time(record.timeSeconds) && record.timeSeconds <= f.timeSeconds + 1e-10
    && record.timeSeconds >= Math.max(0, (f.tick - 1) / i.stepHz) - 1e-10
  for (const e of f.events) {
    if (!e || !text(e.id) || eventIds.has(e.id) || !validParticleSerial(e.particleId) || !validEventTime(e)
      || !['birth', 'hit', 'contact-begin', 'contact-end', 'death'].includes(e.type) || !text(e.nodeId)
      || e.parentParticleId !== null && !validParticleSerial(e.parentParticleId)
      || e.sourceEventId !== null && !text(e.sourceEventId)
      || e.position !== undefined && !vector(e.position, dimensions)
      || e.colliderId !== null && !text(e.colliderId) || e.reason !== null && !text(e.reason)) throw new Error('Invalid particle event identity or time')
    eventIds.set(e.id, e)
  }
  for (const h of f.hits) {
    if (!h || !text(h.id) || hitIds.has(h.id) || !eventIds.has(h.eventId) || !ids.has(h.particleId)
      || ![h.point, h.normal, h.incomingRelativeVelocity, h.outgoingRelativeVelocity].every(v => vector(v, dimensions))
      || Math.abs(Math.hypot(...h.normal) - 1) > 1e-7 || !validEventTime(h)
      || !time(h.toiSeconds) || h.toiSeconds > 1 / i.stepHz + 1e-10 || !integer(h.hitIndex) || h.hitIndex < 1
      || ![h.targetObjectId, h.colliderId, h.contactId].every(text) || !['bounce', 'slide', 'kill', 'query-only'].includes(h.decision)
      || h.impulse?.status !== 'unavailable' || h.impulse.reason !== 'massless-vfx'
      || !(eventIds.get(h.eventId)?.type === 'hit' && eventIds.get(h.eventId)?.particleId === h.particleId && eventIds.get(h.eventId)?.colliderId === h.colliderId)) throw new Error('Invalid particle hit geometry or relationship')
    hitIds.add(h.id)
  }
}
