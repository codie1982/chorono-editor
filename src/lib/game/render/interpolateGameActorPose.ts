import { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { GameActorFrame } from '../runtime/prepareLevel'

/** Sample one presentation pose without changing a committed Actor. Ordinary
 * 2D Actors retain positional interpolation. A hinge subtree is interpolated
 * as a rotation around its moving anchor, so the pivot does not slide through
 * the chord between frame samples. Angles are unwrapped clockwise degrees. */
export function interpolateGameActorPose(actor: GameActorFrame, previous: GameActorFrame | undefined, alpha: number):
  Pick<GameActorFrame, 'x' | 'y' | 'rotation'> {
  if (!previous || alpha === 1) return actor
  const old = previous.assemblySweep, sweep = actor.assemblySweep
  if (old && sweep?.rootId === old.rootId) {
    const angle = (sweep.worldDegrees - old.worldDegrees) * alpha
    const offset = Matrix2D.rotation(angle).applyToVector({ x: previous.x - old.pivot.x, y: previous.y - old.pivot.y })
    return { x: old.pivot.x + (sweep.pivot.x - old.pivot.x) * alpha + offset.x,
      y: old.pivot.y + (sweep.pivot.y - old.pivot.y) * alpha + offset.y, rotation: previous.rotation + angle }
  }
  return { x: previous.x + (actor.x - previous.x) * alpha, y: previous.y + (actor.y - previous.y) * alpha, rotation: actor.rotation }
}
