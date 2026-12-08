import type { SceneEntity } from './types'

/** Extents of a 2D collision shape, in the coordinate space of its owner. */
export interface GameBoxSize {
  readonly width: number
  readonly height: number
}

/** Resolve a 2D box's dimensions in Level design units from a world Actor.
 * Mirrors and half-turns keep the box world-aligned. An angle farther than
 * 1e-9 degrees from a half-turn or nonfinite/empty extents fail with the Actor
 * name. Placement, authoring and Play share this physical profile.
 */
export function gameWorldBoxSize(box: GameBoxSize, entity: SceneEntity): GameBoxSize {
  const { rotation, scaleX, scaleY } = entity.transform
  if (Math.abs(rotation - Math.round(rotation / 180) * 180) > 1e-9) {
    throw new Error(`Rotated boxes cannot enter the Game 2D preview: ${entity.name}.`)
  }
  const width = box.width * Math.abs(scaleX)
  const height = box.height * Math.abs(scaleY)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid game box dimensions: ${entity.name}.`)
  }
  return { width, height }
}

/** Check the planar solver's moving subtree after resolving an Actor's world
 * boxes. The player owns its single moving box. Descendant visuals can move
 * with it, while sensors and secondary colliders require another backend. */
export function assertGameAttachedBoxMotion(actor: {
  name: string; isPlayer: boolean; collider?: GameBoxSize; trigger?: GameBoxSize
}): void {
  if (actor.trigger || (!actor.isPlayer && actor.collider)) {
    throw new Error(`Moving trigger or secondary collider is unsupported: ${actor.name}.`)
  }
}
