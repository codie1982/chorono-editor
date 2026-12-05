import type { Bounds } from '@/lib/geometry/Bounds'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { GameSideScrollerPlayerSettings } from '../physics2d'
import type { GameSideScrollerPhysics2D } from '../types'
import { GAME_STEP_HZ } from './GameClock'
import type { GameInputSample } from './GameInput'
import { moveAgainstBoxes, touchesHorizontalBoxFace } from './kinematicCollision'

/** Own one Player's side-scroller motion for the lifetime of a GameSession.
 * The fixed-step integrated vertical velocity is distinct from observed Actor
 * velocity, which is resolved displacement over the last completed tick.
 * The caller supplies enabled, player-expanded colliders in XY design units.
 * The first profile admits axis-aligned boxes with a full upward face as floor.
 */
export class GameSideScrollerMotion {
  private verticalSpeed = 0
  private coyoteUntil = -1
  private jumpUntil = -1
  private inputGeneration = 0
  private readonly profile: GameSideScrollerPhysics2D

  constructor(profile: GameSideScrollerPhysics2D, private readonly player: GameSideScrollerPlayerSettings & { readonly speed: number }) {
    this.profile = { ...profile }
  }

  /** Apply one 60 Hz tick. A jump edge may launch now or stay buffered for the
   * next eligible tick. A consumed coyote lease cannot grant a second jump.
   * The takeoff tick applies the impulse, and later ticks apply gravity before
   * sweeping. A focus clear discards pending input while preserving momentum.
   */
  move(origin: Vec2, input: GameInputSample, solids: readonly Bounds[], tick: number, inputGeneration: number) {
    if (this.inputGeneration !== inputGeneration) {
      this.jumpUntil = this.coyoteUntil = -1
      this.inputGeneration = inputGeneration
    }
    const groundedBefore = this.verticalSpeed >= 0 && touchesHorizontalBoxFace(origin, solids, -1)
    if (groundedBefore) this.coyoteUntil = tick + this.player.coyoteTicks
    if (input.jump) this.jumpUntil = tick + this.player.jumpBufferTicks
    if (tick <= this.jumpUntil && tick <= this.coyoteUntil) {
      this.verticalSpeed = -this.player.jumpSpeed
      this.jumpUntil = this.coyoteUntil = -1
    } else {
      const speed = groundedBefore ? 0 : this.verticalSpeed
      this.verticalSpeed = Math.min(this.profile.maxFallSpeed, speed + this.profile.gravityY / GAME_STEP_HZ)
    }

    const movement = moveAgainstBoxes(origin, {
      x: input.x * this.player.speed / GAME_STEP_HZ, y: this.verticalSpeed / GAME_STEP_HZ,
    }, solids)
    const ceiling = this.verticalSpeed < 0 && touchesHorizontalBoxFace(movement.position, solids, 1)
    if (movement.normals.y || ceiling) this.verticalSpeed = 0
    const grounded = this.verticalSpeed >= 0 && touchesHorizontalBoxFace(movement.position, solids, -1)
    if (grounded) {
      this.verticalSpeed = 0
      this.coyoteUntil = tick + this.player.coyoteTicks
      // Landing remains visible for this tick. An active buffer can launch on the next one.
      if (this.player.jumpBufferTicks && this.jumpUntil === tick) this.jumpUntil = tick + 1
    }
    return { ...movement, grounded }
  }
}
