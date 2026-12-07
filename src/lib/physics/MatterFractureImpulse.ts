import Matter from 'matter-js'
import type { RigidFractureEvent } from '@/lib/types/physics'
import { MATTER_BASE_DELTA_MS } from './MatterContactVelocity'

type RadialProfile = NonNullable<RigidFractureEvent['radialImpulse']>

/** One radial SI impulse at an authored fragment center in composition pixels.
 * The field is compactly supported; its singular center deterministically
 * points along +X. Handbook v1.1 p. 25. */
export function fractureRadialImpulseAt(profile: RadialProfile, point: Matter.Vector): Matter.Vector {
  const x = point.x - profile.centerWorldPx.x, y = point.y - profile.centerWorldPx.y
  const radius = Math.hypot(x, y)
  if (radius >= profile.radiusPx || !profile.impulseNewtonSeconds) return { x: 0, y: 0 }
  const impulse = profile.impulseNewtonSeconds * (1 - radius / profile.radiusPx) ** profile.falloff
  if (radius <= 1e-9) return { x: impulse, y: 0 }
  return { x: impulse * x / radius, y: impulse * y / radius }
}

/** Apply the sum of fragment impulses to one physical Matter body. A loose
 * fragment has one center and no torque. A bonded component accumulates
 * linear and angular impulses about its actual COM before the conversion.
 * Matter mass is kg and inertia kg·px², velocities use its 60 Hz base delta.
 * External impulse adds exactly its net linear and angular momentum. */
export function applyMatterFractureRadialImpulse(
  body: Matter.Body, profile: RadialProfile, centers: readonly Matter.Vector[], pixelsPerMeter: number,
): void {
  let x = 0, y = 0, angular = 0
  for (const center of centers) {
    const impulse = fractureRadialImpulseAt(profile, center)
    x += impulse.x
    y += impulse.y
    angular += (center.x - body.position.x) * impulse.y - (center.y - body.position.y) * impulse.x
  }
  const conversion = pixelsPerMeter * MATTER_BASE_DELTA_MS / 1000
  if (x || y) {
    Matter.Body.setVelocity(body, {
      x: body.velocity.x + x * conversion / body.mass,
      y: body.velocity.y + y * conversion / body.mass,
    })
  }
  if (angular) Matter.Body.setAngularVelocity(body, body.angularVelocity + angular * conversion / body.inertia)
}
