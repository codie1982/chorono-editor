import { spatialLerp as lerp, spatialLength as length, spatialSubtract as sub } from '@/lib/geometry/math/spatialVector'
import type { ParticleVector } from '../inspection'
import type { ParticleColliderMotion, ParticleSweepHit } from './ParticleCollider'
import { ParticleSurfaceQuery } from './ParticleSurfaceQuery'
import { particleSweepSeparated } from './ParticleSweepSeparation'

/**
 * Swept sphere/circle query using conservative advancement and a true-distance
 * profile oracle (handbook v1.1 p.28). Error target is 1e-9 m, 96 iterations;
 * unresolved grazing/degenerate input throws, preserving the caller's last safe
 * frame. Motion geometry is prepared piecewise linear, not sampled render data.
 * First contact wins; simultaneous contact ties use lexical collider IDs.
 */
export class ParticleCollisionQuery {
  constructor(private readonly surface = new ParticleSurfaceQuery()) {}

  /** Sweep over a fractional portion of one prepared kinematic interval, without source mutation. */
  first(from: ParticleVector, to: ParticleVector, radius: number, skin: number, motions: readonly ParticleColliderMotion[], startFraction = 0, endFraction = 1): ParticleSweepHit | undefined {
    if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(skin) || skin < 0) throw new Error('Invalid particle contact radius/skin')
    let first: ParticleSweepHit | undefined
    const travel = length(sub(to, from))
    for (const collider of [...motions].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
      const speedBound = travel + this.surface.displacementBound(collider) * (endFraction - startFraction)
      const effectiveRadius = radius + collider.thicknessMeters / 2 + skin
      if (this.surface.sample(collider, from, startFraction).distance > effectiveRadius + 1e-9
        && particleSweepSeparated(collider, from, to, effectiveRadius, startFraction, endFraction)) continue
      let fraction = 0, resolved = false
      for (let iteration = 0; iteration < 96; iteration++) {
        const global = startFraction + fraction * (endFraction - startFraction)
        const sample = this.surface.sample(collider, lerp(from, to, fraction), global)
        const gap = sample.distance - radius - collider.thicknessMeters / 2 - skin
        if (gap <= 1e-9) {
          if (!first || fraction < first.fraction - 1e-12) first = { ...sample, collider, fraction }
          resolved = true; break
        }
        if (!speedBound) { resolved = true; break }
        const next = fraction + gap / speedBound * 0.9
        if (next > 1) { resolved = true; break }
        if (next === fraction) throw new Error(`Particle sweep lost numerical progress at ${collider.id}`)
        fraction = next
      }
      if (!resolved) throw new Error(`Particle sweep iteration budget exceeded at ${collider.id}`)
    }
    return first
  }
}
