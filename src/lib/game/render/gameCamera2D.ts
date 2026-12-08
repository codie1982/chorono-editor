import { transformBounds } from '../../geometry/boundsMath'
import type { PathBounds } from '../../geometry/computePathBounds'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { Matrix2D } from '../../geometry/Matrix2D'
import { resolveGameLevelProfile } from '../levelProfile'
import type { GameCamera2D, GameCamera2DBounds, GameCamera2DFollow, GameLevelProfile, Level } from '../types'
import { gameDisplayTransform } from './gameDisplayTransform'

type Size = Readonly<Pick<Level, 'width' | 'height'>>
type World = Size & Readonly<Pick<Level, 'profile'>>

export const GAME_CAMERA2D_POSITION_LIMIT = 1_000_000
export const GAME_CAMERA2D_MIN_HEIGHT = 1
/** The widest projected floor can fit the narrowest supported design ratio. */
export const GAME_CAMERA2D_MAX_HEIGHT = 2 * 32768 * 8192
export const GAME_CAMERA2D_MAX_DEAD_ZONE = 1_000_000
export const GAME_CAMERA2D_MAX_SMOOTHING_SECONDS = 3
export const GAME_CAMERA2D_MIN_BOUNDS_SIZE = 1
export const GAME_CAMERA2D_MAX_BOUNDS_SIZE = 2 * GAME_CAMERA2D_POSITION_LIMIT

/** Seed an explicitly enabled follow camera with centered, immediate tracking
 * and the current Level's bounds. The caller supplies its resolved Actor ID. */
export function createGameCamera2DFollow(targetId: string): GameCamera2DFollow {
  return { targetId, deadZone: { x: 0, y: 0 }, smoothingSeconds: 0, bounds: { kind: 'level' } }
}

/** Resolve a constrained follow policy into an XY world rectangle. An absent
 * rectangle means the camera may reveal space outside the floor. */
export function gameCamera2DFollowBounds(world: Size, bounds: GameCamera2DBounds): PathBounds | undefined {
  if (bounds.kind === 'unbounded') return undefined
  if (bounds.kind === 'level') return { x: 0, y: 0, width: world.width, height: world.height }
  if (bounds.kind === 'custom') return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
}

/** Map the XY gameplay floor to orthographic projected units. In 2.5D each
 * axis advances two horizontal units per vertical unit. Gameplay stays in XY. */
export function gameWorldProjection(profile: GameLevelProfile = '2d'): Matrix2D {
  if (profile === '2.5d') return new Matrix2D(1, .5, -1, .5, 0, 0)
  return Matrix2D.identity()
}

/** Resolve the visible rectangle in projected units for a positive design size.
 * Whole-level Fit frames the projected floor. An authored camera preserves
 * its XY center and projected vertical span and may reveal space outside it. */
export function gameCamera2DProjectedRect(world: World, design: Size, camera?: GameCamera2D,
  profile = resolveGameLevelProfile(world)) {
  const floor = { x: 0, y: 0, width: world.width, height: world.height }
  const projection = gameWorldProjection(profile)
  const bounds = profile === '2d' ? floor : transformBounds(floor, projection)
  const aspect = design.width / design.height
  const height = camera?.viewHeight ?? Math.max(bounds.height, bounds.width / aspect)
  const width = height * aspect
  const center = camera && profile === '2.5d' ? projection.applyToPoint(camera) : camera
  const x = center?.x ?? bounds.x + bounds.width / 2
  const y = center?.y ?? bounds.y + bounds.height / 2
  return { x: x - width / 2, y: y - height / 2, width, height }
}

/** Return the camera frame in XY world units, in screen order from top left
 * clockwise. In 2.5D the corners describe a parallelogram in world space. */
export function gameCamera2DWorldCorners(world: World, design: Size, camera?: GameCamera2D,
  profile = resolveGameLevelProfile(world)): readonly Vec2[] {
  const { x, y, width, height } = gameCamera2DProjectedRect(world, design, camera, profile)
  const projected = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
  if (profile === '2d') return projected
  const inverse = gameWorldProjection(profile).invert()
  return projected.map(point => inverse.applyToPoint(point))
}

/** Resolve a conservative XY world rectangle enclosing the visible frame.
 * Use the four world corners when drawing or picking the exact camera frame. */
export function gameCamera2DWorldRect(world: World, design: Size, camera?: GameCamera2D,
  profile = resolveGameLevelProfile(world)) {
  const rect = gameCamera2DProjectedRect(world, design, camera, profile)
  return profile === '2d' ? rect : transformBounds(rect, gameWorldProjection(profile).invert())
}

/** Map world positions to design pixels. Device scaling, crop, and DPI are
 * applied separately by the host, and do not affect recorded world poses. */
export function gameCamera2DWorldToDesign(world: World, design: Size, camera?: GameCamera2D,
  profile = resolveGameLevelProfile(world)): Matrix2D {
  if (!camera && profile === '2d') return gameDisplayTransform(world, design, 'fit')
  const rect = gameCamera2DProjectedRect(world, design, camera, profile)
  const placement = Matrix2D.scale(design.height / rect.height).translate(-rect.x, -rect.y)
  return profile === '2d' ? placement : placement.multiply(gameWorldProjection(profile))
}

/** Seed one stable camera from a whole-floor Fit at the current design aspect.
 * The caller assigns the identity in the same command that creates the level. */
export function createGameCamera2D(id: string, world: World, design: Size, profile = resolveGameLevelProfile(world)): GameCamera2D {
  return {
    id, name: 'Game Camera', x: world.width / 2, y: world.height / 2,
    viewHeight: gameCamera2DProjectedRect(world, design, undefined, profile).height,
  }
}
