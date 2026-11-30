import { spatialAdd as add, spatialSubtract as sub, spatialScale as scale, spatialDot as dot } from '@/lib/geometry/math/spatialVector'
import type { ParticleVector } from '../inspection'

/**
 * Massless one-way VFX response in world m/s. Restitution scales incoming
 * relative normal speed; friction is explicit artistic tangential damping
 * (not an impulse-based Coulomb coefficient). An outgoing contact adds no
 * normal energy. Caller owns geometric correction, kill and event publication.
 */
export function resolveParticleContact(velocity: ParticleVector, colliderVelocity: ParticleVector, normal: ParticleVector,
  restitution: number, friction: number): { velocity: ParticleVector; incoming: ParticleVector; outgoing: ParticleVector } {
  const incoming = sub(velocity, colliderVelocity), normalSpeed = dot(incoming, normal)
  const outgoing = normalSpeed < 0 ? add(scale(sub(incoming, scale(normal, normalSpeed)), 1 - friction), scale(normal, -restitution * normalSpeed)) : incoming
  return { velocity: add(outgoing, colliderVelocity), incoming, outgoing }
}
