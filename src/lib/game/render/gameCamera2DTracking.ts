import { clamp } from '../../canvas/math/coordinateMath'
import type { PathBounds } from '../../geometry/computePathBounds'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { Matrix2D } from '../../geometry/Matrix2D'
import { resolveGameLevelProfile } from '../levelProfile'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameCamera2D, GameCamera2DFollow, Level } from '../types'
import { gameCamera2DFollowBounds, gameCamera2DWorldRect, gameWorldProjection } from './gameCamera2D'

type Size = Readonly<Pick<Level, 'width' | 'height'>>
type World = Size & Readonly<Pick<Level, 'profile'>>

/** Clamp a center so both visible edges fit within the same world interval.
 * If the view is wider than this interval, its minimum-overflow pose is centered. */
function boundedAxis(value: number, start: number, size: number, halfView: number): number {
  return halfView * 2 >= size ? start + size / 2 : clamp(value, start + halfView, start + size - halfView)
}

/** Pure follow evaluator for a pinned, validated camera and design size. Its
 * dead zone is rectangular in projected units. Level/custom bounds contain the
 * inverse-projected camera footprint in world XY. The caller supplies the
 * previous camera sample and the completed physics center each 60 Hz tick. */
export class GameCamera2DTracker {
  private readonly authored: GameCamera2D
  private readonly projection: Matrix2D
  private readonly inverse: Matrix2D
  private readonly deadZone: Vec2
  private readonly bounds?: PathBounds
  private readonly halfView: Vec2
  private readonly blend: number

  /** Pin plain pose and follow parameters. World size, projection, camera
   * settings and persisted design size have already passed admission. Preview
   * device size is deliberately outside this evaluator. */
  constructor(world: World, design: Size, authored: GameCamera2D & { readonly follow: GameCamera2DFollow }) {
    const { id, name, x, y, viewHeight, follow } = authored
    this.authored = { id, name, x, y, viewHeight }
    const profile = resolveGameLevelProfile(world)
    this.projection = gameWorldProjection(profile)
    this.inverse = this.projection.invert()
    this.bounds = gameCamera2DFollowBounds(world, follow.bounds)
    this.deadZone = { ...follow.deadZone }
    const footprint = gameCamera2DWorldRect(world, design, this.authored, profile)
    this.halfView = { x: footprint.width / 2, y: footprint.height / 2 }
    // First-order response: each tick removes an equal fraction of the remaining distance.
    this.blend = follow.smoothingSeconds === 0 ? 1 : -Math.expm1(-1 / (GAME_STEP_HZ * follow.smoothingSeconds))
  }

  /** Snap at admission, spawn or a camera cut. Retain the authored center when
   * the target fits its dead zone and move just enough otherwise. */
  initial(target: Vec2): GameCamera2D {
    const center = this.clampCenter(this.authored)
    return this.pose(this.desiredCenter(center, target))
  }

  /** Track one completed physics tick. The damped center approaches a reachable
   * target without overshooting the allowed bounds. An unchanged pose reuses
   * the prior detached sample. */
  advance(previous: GameCamera2D, target: Vec2): GameCamera2D {
    const desired = this.desiredCenter(previous, target)
    const center = this.clampCenter({
      x: previous.x + (desired.x - previous.x) * this.blend,
      y: previous.y + (desired.y - previous.y) * this.blend,
    })
    return center.x === previous.x && center.y === previous.y ? previous : this.pose(center)
  }

  /** Solve the minimum projected motion that brings the target into its dead
   * zone, then clip the inverse-transformed center in world coordinates. */
  private desiredCenter(center: Vec2, target: Vec2): Vec2 {
    const start = this.projection.applyToPoint(center)
    const focus = this.projection.applyToPoint(target)
    const dx = focus.x - start.x
    const dy = focus.y - start.y
    const shiftX = dx - clamp(dx, -this.deadZone.x, this.deadZone.x)
    const shiftY = dy - clamp(dy, -this.deadZone.y, this.deadZone.y)
    if (shiftX === 0 && shiftY === 0) return this.clampCenter(center)
    return this.clampCenter(this.inverse.applyToPoint({ x: start.x + shiftX, y: start.y + shiftY }))
  }

  /** Keep the visible inverse-projected footprint inside the world rectangle
   * along each axis which is large enough to contain it. */
  private clampCenter(center: Vec2): Vec2 {
    const bounds = this.bounds
    if (!bounds) return center
    return {
      x: boundedAxis(center.x, bounds.x, bounds.width, this.halfView.x),
      y: boundedAxis(center.y, bounds.y, bounds.height, this.halfView.y),
    }
  }

  /** Publish a detached camera sample without authoring-only follow settings. */
  private pose(center: Vec2): GameCamera2D {
    return Object.freeze({ ...this.authored, x: center.x, y: center.y })
  }
}
