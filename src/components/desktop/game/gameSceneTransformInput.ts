import { angleDegFromPivot, wrapAngle180 } from '@/lib/canvas/math/rotateMath'
import { MIN_SCALE, scaleFactorFromDelta } from '@/lib/canvas/math/scaleMath'
import { constrainAxisDelta } from '@/lib/canvas/math/transformAxes'
import type { gameSceneTransformFrame, GameSceneTransformRequest, GameTransformSpace } from '@/lib/game/sceneTransforms'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { Matrix2D } from '@/lib/geometry/Matrix2D'

export type GameTransformDraftRequest = Extract<GameSceneTransformRequest, { kind: 'move' | 'rotate' | 'scale' | 'pivot' }>
export type GameTransformTool = GameTransformDraftRequest['kind']
export type GameSceneSnap = 'off' | 'grid' | 'pixel'
export type GameTransformHandle = 'x' | 'y' | 'free'
export type GameSceneTransformFrame = ReturnType<typeof gameSceneTransformFrame>

export const GAME_SCENE_GRID_STEP = 24

/** No operation is staged until a handle moves or a field changes. */
export function defaultGameTransformRequest(kind: GameTransformTool, space: GameTransformSpace = 'world'): GameTransformDraftRequest {
  if (kind === 'rotate') return { kind, space, degrees: 0 }
  if (kind === 'scale') return { kind, space, factors: { x: 1, y: 1 } }
  return { kind, space, delta: { x: 0, y: 0 } }
}

/** Detect an authored relative request before allocating a candidate. */
export function hasGameTransformDelta(request: GameTransformDraftRequest): boolean {
  if (request.kind === 'rotate') return request.degrees % 360 !== 0
  if (request.kind === 'scale') return request.factors.x !== 1 || request.factors.y !== 1
  return request.delta.x !== 0 || request.delta.y !== 0
}

/** The gizmo and the planner share world-unit axes. Local follows the
 * signed evaluated Actor axes, while World follows level X and Y. */
export function gameTransformAxisFrame(space: GameTransformSpace, frame: GameSceneTransformFrame): Matrix2D {
  if (space === 'world') return Matrix2D.identity()
  const { x, y } = frame.localAxes
  return new Matrix2D(x.x, x.y, y.x, y.y, 0, 0)
}

interface GameTransformDrag {
  readonly kind: GameTransformTool
  readonly space: GameTransformSpace
  readonly handle: GameTransformHandle
  readonly snap: GameSceneSnap
  readonly frame: GameSceneTransformFrame
  readonly worldToScreen: Matrix2D
  readonly start: Vec2
}

/** Turn a captured CSS-pointer gesture into a relative Game command request.
 * The pointer may leave the level or viewport. Grid and Pixel snap the
 * destination pivot along enabled axes, in 24 and 1 design-unit steps.
 * Rotation is in degrees and scale sensitivity is constant in CSS pixels.
 */
export function gameTransformDragRequest(drag: GameTransformDrag, pointer: Vec2, shift: boolean): GameTransformDraftRequest {
  const { kind, space, frame, handle, snap, start, worldToScreen } = drag
  const screenDelta = { x: pointer.x - start.x, y: pointer.y - start.y }
  if (Math.hypot(screenDelta.x, screenDelta.y) < 1) return defaultGameTransformRequest(kind, space)
  // Normalize away the camera zoom before the affine rank check. A large
  // level in a small dock can have a tiny, fully invertible screen scale.
  const zoom = Math.max(Math.hypot(worldToScreen.a, worldToScreen.b), Math.hypot(worldToScreen.c, worldToScreen.d))
  const normalize = Matrix2D.scale(1 / zoom)
  const screenToWorld = normalize.multiply(worldToScreen).invert().multiply(normalize)
  if (kind === 'rotate') {
    const coordinate = space === 'local' ? frame.parentWorld.invert() : undefined
    const pivot = coordinate?.applyToPoint(frame.pivotWorld) ?? frame.pivotWorld
    const from = screenToWorld.applyToPoint(start)
    const to = screenToWorld.applyToPoint(pointer)
    const startPoint = coordinate?.applyToPoint(from) ?? from
    const endPoint = coordinate?.applyToPoint(to) ?? to
    const degrees = wrapAngle180(angleDegFromPivot(pivot.x, pivot.y, endPoint.x, endPoint.y)
      - angleDegFromPivot(pivot.x, pivot.y, startPoint.x, startPoint.y))
    return { kind, space, degrees: shift ? Math.round(degrees / 15) * 15 : degrees }
  }
  const axes = gameTransformAxisFrame(space, frame)
  const axesInverse = axes.invert()
  const deltaWorld = screenToWorld.applyToVector(screenDelta)
  if (kind === 'scale') {
    const local = axesInverse.applyToVector(deltaWorld)
    const projectedAxes = worldToScreen.multiply(axes)
    const x = local.x * Math.hypot(projectedAxes.a, projectedAxes.b)
    const y = local.y * Math.hypot(projectedAxes.c, projectedAxes.d)
    const factors = scaleFactorFromDelta(x, y, shift || handle === 'free' ? 'both' : handle)
    return { kind, space, factors: { x: Math.max(MIN_SCALE, factors.factorX), y: Math.max(MIN_SCALE, factors.factorY) } }
  }
  const locked = constrainAxisDelta(deltaWorld, handle === 'free' ? null : handle, shift, axes)
  const coordinates = axesInverse.applyToVector({ x: locked.dx, y: locked.dy })
  if (snap !== 'off') {
    const step = snap === 'grid' ? GAME_SCENE_GRID_STEP : 1
    const origin = axesInverse.applyToPoint(frame.pivotWorld)
    if (locked.axis !== 'y') coordinates.x = Math.round((origin.x + coordinates.x) / step) * step - origin.x
    if (locked.axis !== 'x') coordinates.y = Math.round((origin.y + coordinates.y) / step) * step - origin.y
  }
  return { kind, space, delta: coordinates }
}
