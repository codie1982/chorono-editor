/** SI coordinates, explicitly dimensioned independently of legacy Vec2 transforms. */
export type ParticleVector = readonly [number, number] | readonly [number, number, number]

/** Stable uint64 decimal birth serial; array indices and pool slots are never identity. */
export interface ParticleIdentity {
  readonly systemInstanceId: string
  readonly generation: number
  readonly particleId: string
}

/** Immutable identity of the evaluated source and the fixed-step CPU kernel. */
export interface ParticleRecordingIdentity {
  readonly schemaVersion: 1
  readonly systemInstanceId: string
  readonly generation: number
  readonly sourceHash: string
  readonly seed: number
  readonly kernel: 'basic-particles-v1'
  readonly backend: 'cpu-reference-v1'
  readonly spatialMode: 'plane2d' | 'world3d'
  readonly units: { readonly length: 'm'; readonly time: 's'; readonly velocity: 'm/s' }
  /** Absolute composition origin in milliseconds; absent legacy diagnostic records imply zero. */
  readonly originTimeMs?: number
  readonly stepHz: number
}

/** One owned particle state at a frame's exact tick/time, including newly dead particles. */
export interface ParticleMeasurement extends ParticleIdentity {
  readonly birthTimeSeconds: number
  readonly deathTimeSeconds: number | null
  readonly ageSeconds: number
  readonly lifetimeSeconds: number
  readonly alive: boolean
  readonly position: ParticleVector
  readonly velocity: ParticleVector
  readonly localPosition: ParticleVector
  /** Same physical velocity expressed in the emitter basis; not a relative moving-frame derivative. */
  readonly localVelocity: ParticleVector
  readonly radiusMeters: number
  readonly group: string
  readonly spawnDepth: number
  readonly parentParticleId: string | null
  readonly hitCount: number
}

/** Time-stamped event; secondary births reference their parent event and particle. */
export interface ParticleEvent {
  readonly id: string
  readonly type: 'birth' | 'hit' | 'contact-begin' | 'contact-end' | 'death'
  readonly particleId: string
  readonly parentParticleId: string | null
  readonly sourceEventId: string | null
  readonly nodeId: string
  readonly tick: number
  readonly substep: number
  readonly timeSeconds: number
  readonly colliderId: string | null
  readonly reason: string | null
  /** Optional exact world-SI position for source-event playback. Older clips omit it. */
  readonly position?: ParticleVector
}

/**
 * A geometric hit and its applied response. TOI is seconds since the tick start;
 * vectors are world SI coordinates, normals unit length. This massless VFX
 * profile does not claim an impulse in N·s.
 */
export interface ParticleHit {
  readonly id: string
  readonly eventId: string
  readonly particleId: string
  readonly targetObjectId: string
  readonly colliderId: string
  readonly contactId: string
  readonly hitIndex: number
  readonly tick: number
  readonly substep: number
  readonly timeSeconds: number
  readonly toiSeconds: number
  readonly point: ParticleVector
  readonly normal: ParticleVector
  readonly incomingRelativeVelocity: ParticleVector
  readonly outgoingRelativeVelocity: ParticleVector
  readonly decision: 'bounce' | 'slide' | 'kill' | 'query-only'
  readonly impulse: { readonly status: 'unavailable'; readonly reason: 'massless-vfx' }
}

/**
 * Complete, internally consistent post-tick snapshot, owned by its producer.
 * Arrays contain all particles alive during this tick, all events and all hits;
 * inspection/capture must clone or encode before the producer reuses buffers.
 */
export interface ParticleMeasurementFrame {
  readonly identity: ParticleRecordingIdentity
  readonly snapshotId: string
  readonly tick: number
  readonly timeSeconds: number
  readonly particles: readonly ParticleMeasurement[]
  readonly events: readonly ParticleEvent[]
  readonly hits: readonly ParticleHit[]
}

/** Collision-free identity key, preserving decimal serials beyond JS integer precision. */
export function particleIdentityKey(identity: ParticleIdentity): string {
  return JSON.stringify([identity.systemInstanceId, identity.generation, identity.particleId])
}
