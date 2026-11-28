import type { ParticleMeasurementFrame, ParticleMeasurement } from '../inspection'

/** Complete CPU tick fixture; ID 501 is deliberately outside a 200-row preview. */
export function measurementFrame(tick = 0, count = 501): ParticleMeasurementFrame {
  const identity = { schemaVersion: 1, systemInstanceId: 'emitter', generation: 2, sourceHash: 'source', seed: 3,
    kernel: 'basic-particles-v1', backend: 'cpu-reference-v1', spatialMode: 'plane2d', stepHz: 60,
    units: { length: 'm', time: 's', velocity: 'm/s' } } as const
  return { identity, snapshotId: `source:2:${tick}`, tick, timeSeconds: tick / 60,
    particles: Array.from({ length: count }, (_, i): ParticleMeasurement => ({ systemInstanceId: 'emitter', generation: 2,
      particleId: String(i + 1), birthTimeSeconds: 0, deathTimeSeconds: null, ageSeconds: tick / 60, lifetimeSeconds: 10,
      alive: true, position: [i, 0], velocity: [0, 0], localPosition: [i, 0], localVelocity: [0, 0], radiusMeters: 0.01,
      group: 'main', spawnDepth: 0, parentParticleId: null, hitCount: 0 })), events: [], hits: [] }
}
