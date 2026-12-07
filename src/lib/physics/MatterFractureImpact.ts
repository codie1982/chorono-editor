import Matter from 'matter-js'
import type { RigidBodyBakeRecipe, RigidBodySnapshot, RigidFractureEvent } from '@/lib/types/physics'
import { contactPoint, MATTER_BASE_DELTA_MS, velocityAtPoint } from './MatterContactVelocity'

export interface MatterFractureImpact {
  readonly contactBodyId: string
  readonly relativeNormalSpeedPxPerSecond: number
  readonly contactPointPx: Matter.Vector
  readonly contactNormal: Matter.Vector
  readonly sourceVelocity: Matter.Vector
}

/**
 * Owns only temporary contact candidates and pins for applied fracture events.
 * Waiting sources keep their authored pose with static collision response.
 * A qualifying collision removes the pin after integration and before the
 * native resolver assembles that tick's pair mass. Matter then applies one
 * normal collision response, including when the other body is kinematic.
 */
export class MatterFractureImpactGate {
  private readonly candidates = new Map<string, MatterFractureImpact>()
  private readonly waiting = new Map<string, RigidFractureEvent>()
  private readonly events: readonly RigidFractureEvent[]

  constructor(private readonly applied: boolean, events: RigidBodyBakeRecipe['fractureEvents']) {
    this.events = events ?? []
  }

  /** A held collision proxy has finite mass again as soon as it is released. */
  hold(body: Matter.Body, snapshot: RigidBodySnapshot): boolean {
    const event = this.events.find(candidate => candidate.sourceBodyId === snapshot.bodyId && candidate.waitForTrigger)
    if (!this.applied || !event) return false
    Matter.Body.setStatic(body, true)
    for (const part of body.parts) {
      part.friction = snapshot.material.friction
      part.restitution = snapshot.material.restitution
    }
    this.waiting.set(snapshot.bodyId, event)
    return true
  }

  /** Let Matter compute the qualifying waiting contact using its own convex
   * collision queries and filters, including compound source parts. At most
   * one candidate per event survives each tick. */
  beforeSolve(bodies: ReadonlyMap<string, Matter.Body>, deltaMs: number): void {
    this.waiting.forEach((event, sourceId) => {
      if (event.trigger?.kind !== 'impact') return
      const source = bodies.get(sourceId)
      if (!source) return
      for (const colliderId of event.trigger.colliderBodyIds) {
        const collider = bodies.get(colliderId)
        if (!collider || !Matter.Detector.canCollide(source.collisionFilter, collider.collisionFilter)
          || !Matter.Bounds.overlaps(source.bounds, collider.bounds)) continue
        const firstMoverPart = collider.parts.length === 1 ? 0 : 1
        const firstSourcePart = source.parts.length === 1 ? 0 : 1
        for (let i = firstMoverPart; i < collider.parts.length; i++) {
          for (let j = firstSourcePart; j < source.parts.length; j++) {
            const moverPart = collider.parts[i], sourcePart = source.parts[j]
            if (!Matter.Bounds.overlaps(moverPart.bounds, sourcePart.bounds)) continue
            const collision = Matter.Collision.collides(moverPart, sourcePart)
            if (collision) this.capture(event, collision, source, collider)
          }
        }
      }
      if (this.candidates.has(event.id)) {
        this.release(sourceId, source)
        // The pinned proxy skipped Body.update. Its new velocity is resolved
        // in this tick's units and needs the same normalization as the other body.
        const stepBody = source as Matter.Body & { deltaTime: number }
        stepBody.deltaTime = deltaMs
      }
    })
  }

  /** A native new collision can trigger any currently unactivated fracture.
   * The legacy speed calculation remains on its pre-existing units. */
  captureNative(collision: Matter.Collision, activated: ReadonlySet<string>): void {
    const { parentA, parentB } = collision
    for (const event of this.events) {
      if (event.trigger?.kind !== 'impact' || activated.has(event.id) || this.waiting.has(event.sourceBodyId)) continue
      if (event.sourceBodyId === parentA.label) this.capture(event, collision, parentA, parentB)
      else if (event.sourceBodyId === parentB.label) this.capture(event, collision, parentB, parentA)
    }
  }

  /** Read a candidate only within the same fixed tick. */
  candidate(eventId: string): MatterFractureImpact | undefined {
    return this.candidates.get(eventId)
  }

  /** Restore a held proxy for a timed event or a qualifying contact. */
  release(sourceId: string, source: Matter.Body): void {
    if (this.waiting.delete(sourceId)) Matter.Body.setStatic(source, false)
  }

  /** Drop transient collision evidence before entering the next solver tick. */
  endStep(): void {
    this.candidates.clear()
  }

  /** Record the strongest closing speed in composition pixels per second.
   * Before Matter normalizes velocities at the end of a step, its raw fields
   * are step displacement. The applied profile uses the native normalized
   * getters, so impact thresholds are independent of solver Hz. */
  private capture(event: RigidFractureEvent, collision: Matter.Collision, source: Matter.Body, other: Matter.Body): void {
    if (event.trigger?.kind !== 'impact' || !event.trigger.colliderBodyIds.includes(other.label)
      || source.isSensor || other.isSensor) return
    const point = contactPoint(collision, source, other)
    const side = collision.parentA === source ? 1 : -1
    const normal = { x: collision.normal.x * side, y: collision.normal.y * side }
    const at = this.applied ? normalizedContactVelocity : velocityAtPoint
    const sourceAtContact = at(source, point), otherAtContact = at(other, point)
    const closing = (otherAtContact.x - sourceAtContact.x) * normal.x + (otherAtContact.y - sourceAtContact.y) * normal.y
    const speed = Math.max(0, closing * 1000 / MATTER_BASE_DELTA_MS)
    if (speed + 1e-7 < event.trigger.minimumRelativeNormalSpeedPxPerSecond
      || speed <= (this.candidates.get(event.id)?.relativeNormalSpeedPxPerSecond ?? -Infinity)) return
    this.candidates.set(event.id, {
      contactBodyId: other.label, contactPointPx: point, contactNormal: normal,
      relativeNormalSpeedPxPerSecond: speed, sourceVelocity: Matter.Body.getVelocity(source),
    })
  }
}

/** Use velocity at the actual manifold point, including angular motion. */
function normalizedContactVelocity(body: Matter.Body, point: Matter.Vector): Matter.Vector {
  const linear = Matter.Body.getVelocity(body), angular = Matter.Body.getAngularVelocity(body)
  return {
    x: linear.x - angular * (point.y - body.position.y),
    y: linear.y + angular * (point.x - body.position.x),
  }
}

/** Measure net closing-direction momentum accepted by the solved source.
 * Matter clears its cached normalImpulse for fast impacts, so this phase
 * change in momentum supplies the one-time estimated bond load. No second
 * velocity impulse is applied. Units are kg·composition-px/s, consistent
 * with the existing bond graph's contact load. */
export function appliedFractureStrikeLoad(source: Matter.Body, impact: MatterFractureImpact): number {
  const velocity = Matter.Body.getVelocity(source)
  return Math.max(0, source.mass * 1000 / MATTER_BASE_DELTA_MS * (
    (velocity.x - impact.sourceVelocity.x) * impact.contactNormal.x
    + (velocity.y - impact.sourceVelocity.y) * impact.contactNormal.y
  ))
}
