import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { RigGoal } from '../../rig2d/frame'
import { gameTransformMatrix } from '../project'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameActorFrame } from '../runtime/prepareLevel'
import type { GameIKBinding } from './types'

export type ResolvedGameIKPoint = { readonly point: Readonly<Vec2> }
  | { readonly index: number; readonly offset: Readonly<Vec2> }

interface GoalTransition {
  readonly target: ResolvedGameIKPoint
  readonly from: number
  readonly to: number
  readonly tick: number
  readonly durationMs: number
}

/** Own the transient goal envelope for one chain of one Actor. Successful behavior commands
 * change the envelope after the current solve. The next fixed tick resolves
 * the target from current physics poses and borrows no editor state. */
export class GameIKPlayback {
  private transition?: GoalTransition
  private sampled?: { readonly tick: number; readonly point: Readonly<Vec2> }

  constructor(readonly binding: GameIKBinding, private readonly width: number, private readonly height: number) {}

  /** Queue the result of a committed invocation. A repeated Set on an
   * Overlap edge preserves the existing envelope. Clear starts release. */
  change(tick: number, target?: ResolvedGameIKPoint): void {
    const previous = this.transition
    const to = target ? 1 : 0
    if (!target && !previous || previous?.to === to && (!target || samePoint(previous.target, target))) return
    this.transition = { target: target ?? previous!.target, from: this.weight(tick), to, tick,
      durationMs: target ? this.binding.blendInMs : this.binding.blendOutMs }
  }

  /** Map the target through the rigged Actor's inverse world pose and into
   * composition units. No writable pose or source reference escapes. */
  sample(tick: number, actor: GameActorFrame, actors: readonly GameActorFrame[]): RigGoal | undefined {
    this.sampled = undefined
    const current = this.transition
    if (!current) return undefined
    const influence = this.weight(tick)
    if (influence <= 0) {
      if (!current.to) this.transition = undefined
      return undefined
    }
    const { target } = current
    const world = 'point' in target ? target.point : gameTransformMatrix(actors[target.index]).applyToPoint(target.offset)
    const basis = gameTransformMatrix(actor).translate(-this.width / 2, -this.height / 2)
    this.sampled = { tick, point: world }
    return { point: basis.invert().applyToPoint(world), space: 'composition', weight: this.binding.goalWeight, influence }
  }

  /** Report the unblended world goal used on this tick. Later Set or Clear
   * commands cannot change the measurement until their next solve. */
  sampledTarget(tick: number): Readonly<Vec2> | undefined {
    return this.sampled?.tick === tick ? this.sampled.point : undefined
  }

  /** Evaluate an envelope from the absolute tick so render cadence cannot
   * change the outcome or move its endpoint. */
  private weight(tick: number): number {
    const current = this.transition
    if (!current) return 0
    const alpha = current.durationMs === 0 ? 1 : Math.min(1, (tick - current.tick) * 1000 / GAME_STEP_HZ / current.durationMs)
    return current.from + (current.to - current.from) * alpha
  }
}

/** Compare target addresses and coordinates, not caller object identity. */
function samePoint(a: ResolvedGameIKPoint, b: ResolvedGameIKPoint): boolean {
  if ('point' in a) return 'point' in b && a.point.x === b.point.x && a.point.y === b.point.y
  return 'index' in b && a.index === b.index && a.offset.x === b.offset.x && a.offset.y === b.offset.y
}
