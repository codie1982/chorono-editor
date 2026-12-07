import Matter from 'matter-js'
import type { RigidBodySnapshot } from '@/lib/types/physics'
import { contactPoint, MATTER_BASE_DELTA_MS, velocityAtPoint } from './MatterContactVelocity'
import { prepareRigidKinematicPose } from './RigidKinematicMotion'
import type { RigidPose2D } from './RigidVisualTransform'

/** Convert source composition px/s and deg/s at the native solver boundary. */
export function setInitialRigidVelocity(body: Matter.Body, input: RigidBodySnapshot): void {
  Matter.Body.setVelocity(body, {
    x: input.initialVelocityPxPerSecond.x * MATTER_BASE_DELTA_MS / 1000,
    y: input.initialVelocityPxPerSecond.y * MATTER_BASE_DELTA_MS / 1000,
  })
  Matter.Body.setAngularVelocity(body, input.initialAngularVelocityDegPerSecond * Math.PI / 180 * MATTER_BASE_DELTA_MS / 1000)
}

/** Fixed-step drivers for bodies already owned by one Matter backend.
 *
 * Kinematics keep infinite solver mass and explicit Timeline pose. Their
 * authored displacement and angle change feed native contact velocity.
 * On Impact dynamics sleep until an arriving collider contacts them. Native
 * sleeping skips static/kinematic vs sleeping pairs, so moved kinematics get
 * one restricted overlap check before ordinary contact resolution.
 */
export class MatterRigidBodyDrivers {
  private readonly trajectories: { body: Matter.Body; poseAt(time: number): RigidPose2D }[] = []
  private readonly dormant = new Map<Matter.Body, RigidBodySnapshot>()
  private readonly moved: Matter.Body[] = []

  register(body: Matter.Body, input: RigidBodySnapshot): void {
    if (input.motionType === 'kinematic') {
      if (!input.kinematic) throw new Error(`Kinematic source missing: ${input.bodyId}`)
      this.trajectories.push({ body, poseAt: prepareRigidKinematicPose(input, input.kinematic) })
    } else if (input.motionType === 'dynamic' && input.initialActivation === 'onImpact') {
      this.dormant.set(body, input)
      Matter.Sleeping.set(body, true)
    } else if (input.motionType === 'dynamic') setInitialRigidVelocity(body, input)
  }

  /** Prepare authored endpoints before Matter integrates the dynamic bodies.
   * Delta is the exact fixed step in milliseconds. No native pose is exported. */
  prepareStep(timelineTimeMs: number, deltaMs: number): void {
    this.moved.length = 0
    for (const { body, poseAt } of this.trajectories) {
      const { centerX, centerY, angleDeg } = poseAt(timelineTimeMs)
      const angle = angleDeg * Math.PI / 180
      const dx = centerX - body.position.x, dy = centerY - body.position.y, da = angle - body.angle
      const normalization = MATTER_BASE_DELTA_MS / deltaMs
      // Matter skips integration on static proxies, so record the actual
      // current delta for setVelocity and the contact solver's Verlet state.
      const timed = body as Matter.Body & { deltaTime: number }
      timed.deltaTime = deltaMs
      Matter.Body.setVelocity(body, { x: dx * normalization, y: dy * normalization })
      Matter.Body.setAngularVelocity(body, da * normalization)
      if (dx || dy || da) {
        Matter.Body.setPosition(body, { x: centerX, y: centerY })
        Matter.Body.setAngle(body, angle)
        this.moved.push(body)
      }
    }
    if (!this.moved.length) return
    this.dormant.forEach((_, body) => {
      for (const collision of Matter.Query.collides(body, this.moved)) {
        const other = collision.parentA === body ? collision.parentB : collision.parentA
        if (allowed(body, other)) this.wakeOnClosing(body, other, collision)
      }
    })
  }

  /** Also admit a low-speed strike that Matter's ordinary sleep threshold
   * would ignore. A body at rest against a static ground never self-starts. */
  onCollision(collision: Matter.Collision, bodyA: Matter.Body, bodyB: Matter.Body): void {
    this.wakeOnClosing(bodyA, bodyB, collision)
    this.wakeOnClosing(bodyB, bodyA, collision)
  }

  /** Called by native waking before resolution. A configured launch velocity
   * is applied once, so it participates in the same impact response. */
  onWake(body: Matter.Body): void {
    const input = this.dormant.get(body)
    if (!input) return
    this.dormant.delete(body)
    setInitialRigidVelocity(body, input)
  }

  private wakeOnClosing(body: Matter.Body, other: Matter.Body, collision: Matter.Collision): void {
    if (!this.dormant.has(body) || !body.isSleeping || other.isSleeping) return
    const point = contactPoint(collision, body, other)
    const source = velocityAtPoint(body, point), incoming = velocityAtPoint(other, point)
    const side = collision.parentA === body ? 1 : -1
    const speed = side * ((incoming.x - source.x) * collision.normal.x + (incoming.y - source.y) * collision.normal.y)
    if (speed > 1e-7) Matter.Sleeping.set(body, false)
  }
}

/** Query.collides measures geometry only, so apply the exact native category
 * and mask rule before using overlap as physical contact evidence. */
function allowed(a: Matter.Body, b: Matter.Body): boolean {
  return ((a.collisionFilter.mask ?? 0xFFFFFFFF) & (b.collisionFilter.category ?? 1)) !== 0
    && ((b.collisionFilter.mask ?? 0xFFFFFFFF) & (a.collisionFilter.category ?? 1)) !== 0
}
