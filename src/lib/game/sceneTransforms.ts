import { transformAxisFrame } from '../canvas/math/transformAxes'
import type { Vec2 } from '../geometry/CoordinateSystem'
import { Matrix2D } from '../geometry/Matrix2D'
import { resolveSelectionRoots } from '../selection/selectionRoots'
import { GAME_TRANSFORM_FIELD_IDS } from './componentRegistry'
import { gameWorldBoxSize } from './gameBox2D'
import { gameEntitySubtree, gamePoseFromMatrix, gameTransformMatrix, gameWorldMatrices, resolveGameWorldEntity } from './project'
import type { GameManipulationPivot2D, GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from './types'
import { assertGameProject, isGameManipulationPivot2D, isGameTransform2D } from './validation'

export type GameTransformSpace = 'world' | 'local'

/** A selected Actor or a level-local selection with a designated primary. */
export type GameTransformTarget = string | { readonly ids: readonly string[]; readonly primaryId: string }

/** Relative tools use world-length design units, clockwise degrees or positive
 * scale multipliers. Absolute Inspector poses are expressed in the parent. */
export type GameSceneTransformRequest =
  | { kind: 'move'; space: GameTransformSpace; delta: Readonly<Vec2> }
  | { kind: 'rotate'; space: GameTransformSpace; degrees: number }
  | { kind: 'scale'; space: GameTransformSpace; factors: Readonly<Vec2> }
  | { kind: 'pivot'; space: GameTransformSpace; delta: Readonly<Vec2> }
  | { kind: 'pose'; transform: GameTransform2D }
  | { kind: 'pose-fields'; fields: Readonly<Partial<GameTransform2D>> }
  | { kind: 'reflect'; axis: 'x' | 'y'; pivot: 'selection' | 'world' }

type DirectPoseRequest = Exclude<GameSceneTransformRequest, { kind: 'reflect' }>

/** Source candidate and the corresponding detached world Actor preview.
 * No change retains the base source identity. The consumer can publish only
 * while that identity still owns the current Game history revision.
 */
export interface GameSceneTransformPlan {
  readonly baseSource: GameProjectSourceV1
  readonly source: GameProjectSourceV1
  readonly entities: readonly SceneEntity[]
  readonly pivotWorld: Readonly<Vec2>
  readonly mirrorLine?: { readonly axis: 'x' | 'y'; readonly position: number }
}

const origin = Object.freeze({ x: 0, y: 0 })

/** Map the authored tool anchor to world design units. Older Actor records
 * without an anchor use their origin. Geometry and physics retain that origin. */
export function gameManipulationPivotWorld(entity: SceneEntity, world: Matrix2D): Vec2 {
  return world.applyToPoint(entity.manipulationPivot2d ?? origin)
}

/** Resolve independent roots in authored order. A primary descendant uses
 * the participating ancestor that owns its world edit. Reject stale IDs and
 * malformed ancestry before returning source records borrowed from the level. */
export function resolveGameSceneTransformSelection(level: Level, target: GameTransformTarget): {
  roots: readonly SceneEntity[]; primaryRoot: SceneEntity
} {
  const { ids, primaryId } = typeof target === 'string' ? { ids: [target], primaryId: target } : target
  if (!ids.includes(primaryId)) throw new Error('The primary Actor is outside the current selection.')
  const resolved = resolveSelectionRoots(level.entities, ids, undefined, 'Actor')
  if (!resolved.ok) throw new Error(`${resolved.reason} Actor ${resolved.layerId} in ${level.name}.`)
  const primaryAncestors = resolved.ancestors.get(primaryId)!
  const primaryRoot = resolved.roots.find(actor => actor.id === primaryId || primaryAncestors.includes(actor))!
  return { roots: resolved.roots, primaryRoot }
}

/** Capture one root's authored pose and parent frame from immutable, valid world matrices. */
function gameSceneTransformContext(entity: SceneEntity, worlds: ReadonlyMap<string, Matrix2D>) {
  const world = worlds.get(entity.id)!
  const parentWorld = entity.parentId ? worlds.get(entity.parentId)! : Matrix2D.identity()
  return { entity, world, parentWorld, pivotWorld: gameManipulationPivotWorld(entity, world) }
}

/** Return the primary root's world anchor and matrices for handles and input.
 * Axes preserve orientation and reflections, normalized to world unit lengths.
 * Root IDs are in authored order, independent of how the user selected them. */
export function gameSceneTransformFrame(level: Level, target: GameTransformTarget) {
  const { roots, primaryRoot } = resolveGameSceneTransformSelection(level, target)
  const { world, parentWorld, pivotWorld } = gameSceneTransformContext(primaryRoot, gameWorldMatrices(level))
  const axes = transformAxisFrame('local', world)
  return {
    world, parentWorld, pivotWorld, rootIds: roots.map(actor => actor.id), primaryRootId: primaryRoot.id,
    localAxes: { x: axes.applyToVector({ x: 1, y: 0 }), y: axes.applyToVector({ x: 0, y: 1 }) },
  }
}

/** Convert tool-axis deltas to world design units. A local axis rotates and
 * mirrors with the Actor but does not multiply travel by its accumulated scale. */
function gameWorldDelta(delta: Readonly<Vec2>, space: GameTransformSpace, world: Matrix2D): Readonly<Vec2> {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) throw new Error('Transform movement must be finite.')
  return space === 'local' ? transformAxisFrame('local', world).applyToVector(delta) : delta
}

/** Change the local rotation or scales while holding the Actor-local anchor
 * fixed in its parent's coordinates. Child records need no compensating edit. */
function poseAroundLocalPivot(previous: GameTransform2D, next: GameTransform2D, pivot: GameManipulationPivot2D): GameTransform2D {
  const before = gameTransformMatrix(previous).applyToVector(pivot)
  const after = gameTransformMatrix(next).applyToVector(pivot)
  return { ...next, x: next.x + (before.x - after.x), y: next.y + (before.y - after.y) }
}

/** Convert a common world operation into one root's parent-local signed TRS,
 * preserving its authored X sign except when an X reflection changes it. */
function poseFromWorldChange(frame: ReturnType<typeof gameSceneTransformContext>, worldChange: Matrix2D, flipX = false): GameTransform2D {
  const pose = frame.parentWorld.invert().multiply(worldChange).multiply(frame.world)
  return gamePoseFromMatrix(pose, frame.entity.name, (frame.entity.transform.scaleX < 0) !== flipX)
}

/** Calculate a root pose or anchor from the original gesture frame. No
 * candidate is derived from a previous preview. Reject loss of exact TRS. */
function transformEntity(frame: ReturnType<typeof gameSceneTransformContext>, request: DirectPoseRequest): SceneEntity {
  const { entity, world, parentWorld, pivotWorld } = frame
  const previous = entity.transform
  const pivot = entity.manipulationPivot2d ?? origin
  if (request.kind === 'pivot') {
    const delta = world.invert().applyToVector(gameWorldDelta(request.delta, request.space, world))
    const next = { x: pivot.x + delta.x, y: pivot.y + delta.y }
    if (!isGameManipulationPivot2D(next)) throw new Error(`Manipulation pivot is outside the design-unit range for ${entity.name}.`)
    if (next.x === pivot.x && next.y === pivot.y) return entity
    if (next.x === 0 && next.y === 0) {
      const rest = { ...entity }
      delete rest.manipulationPivot2d
      return rest
    }
    return { ...entity, manipulationPivot2d: next }
  }

  let transform: GameTransform2D
  if (request.kind === 'pose') transform = { ...request.transform }
  else if (request.kind === 'pose-fields') {
    transform = { ...previous }
    for (const field of GAME_TRANSFORM_FIELD_IDS) {
      const value = request.fields[field]
      if (value !== undefined) transform[field] = value
    }
  } else if (request.kind === 'move') {
    const delta = parentWorld.invert().applyToVector(gameWorldDelta(request.delta, request.space, world))
    transform = { ...previous, x: previous.x + delta.x, y: previous.y + delta.y }
  } else {
    let operation: Matrix2D
    let local: GameTransform2D
    if (request.kind === 'rotate') {
      if (!Number.isFinite(request.degrees)) throw new Error('Rotation must be finite.')
      const degrees = request.degrees % 360
      if (degrees === 0) return entity
      local = { ...previous, rotation: previous.rotation + degrees }
      operation = Matrix2D.rotation(degrees)
    } else {
      const { x, y } = request.factors
      if (![x, y].every(factor => Number.isFinite(factor) && factor > 0)) {
        throw new Error('Scale factors must be positive and finite.')
      }
      if (x === 1 && y === 1) return entity
      local = { ...previous, scaleX: previous.scaleX * x, scaleY: previous.scaleY * y }
      operation = Matrix2D.scale(x, y)
    }
    const delta = Matrix2D.translation(pivotWorld.x, pivotWorld.y).multiply(operation).translate(-pivotWorld.x, -pivotWorld.y)
    transform = request.space === 'local' ? poseAroundLocalPivot(previous, local, pivot)
      : poseFromWorldChange(frame, delta)
  }

  if (!isGameTransform2D(transform)) throw new Error(`Transform is outside the supported range for ${entity.name}.`)
  return GAME_TRANSFORM_FIELD_IDS.every(field => previous[field] === transform[field]) ? entity : { ...entity, transform }
}

/** Calculate each replacement from the same starting hierarchy snapshot.
 * Move shares a single world displacement without decomposing peer poses.
 * Rotate and Scale derive the common world operator from the primary's
 * accepted edit, preserving its existing Local semantics. Mirror reflects
 * the entire group about one line and uses the same signed TRS checks. */
function planRootTransforms(roots: readonly SceneEntity[], primary: ReturnType<typeof gameSceneTransformContext>,
  baseWorlds: ReadonlyMap<string, Matrix2D>, request: GameSceneTransformRequest) {
  const changed = new Map<string, SceneEntity>()
  if (request.kind === 'reflect') {
    const pivot = request.pivot === 'selection' ? primary.pivotWorld : origin
    const flipX = request.axis === 'x'
    const position = flipX ? pivot.x : pivot.y
    const reflection = Matrix2D.translation(pivot.x, pivot.y)
      .scale(flipX ? -1 : 1, flipX ? 1 : -1).translate(-pivot.x, -pivot.y)
    for (const root of roots) {
      const frame = gameSceneTransformContext(root, baseWorlds)
      const next = transformEntity(frame, { kind: 'pose', transform: poseFromWorldChange(frame, reflection, flipX) })
      if (next !== root) changed.set(root.id, next)
    }
    return { changed, mirrorLine: { axis: request.axis, position } }
  }
  const actor = transformEntity(primary, request)
  if (actor !== primary.entity) changed.set(actor.id, actor)
  if (roots.length > 1 && request.kind !== 'pivot') {
    const relative = request.kind === 'rotate' || request.kind === 'scale'
    const worldChange = relative && actor !== primary.entity
      ? primary.parentWorld.multiply(gameTransformMatrix(actor.transform)).multiply(primary.world.invert()) : undefined
    if (!relative || worldChange) {
      const peerRequest: DirectPoseRequest = request.kind === 'move' && request.space === 'local'
        ? { ...request, space: 'world', delta: gameWorldDelta(request.delta, 'local', primary.world) } : request
      for (const root of roots) {
        if (root === primary.entity) continue
        const frame = gameSceneTransformContext(root, baseWorlds)
        const next = transformEntity(frame, worldChange ? { kind: 'pose', transform: poseFromWorldChange(frame, worldChange) } : peerRequest)
        if (next !== root) changed.set(root.id, next)
      }
    }
  }
  return { changed }
}

/** Stage one Game transform transaction. Preserve the hierarchy, child local
 * records and Actor IDs. Relative tools share the primary root frame. Absolute
 * fields use each root's authored parent space. Pivot only relocates the
 * primary root's saved anchor. Validate the affected forest and effective
 * colliders before returning the candidate and its world-space preview. */
export function planGameSceneTransform(source: GameProjectSourceV1, levelId: string, target: GameTransformTarget,
  request: GameSceneTransformRequest): GameSceneTransformPlan {
  const level = source.levels.find(candidate => candidate.id === levelId)
  if (!level) throw new Error(`Level ${levelId} no longer exists.`)
  const { roots, primaryRoot } = resolveGameSceneTransformSelection(level, target)
  const baseWorlds = gameWorldMatrices(level)
  const frame = gameSceneTransformContext(primaryRoot, baseWorlds)
  const { changed, mirrorLine } = planRootTransforms(roots, frame, baseWorlds, request)
  if (!changed.size) return { baseSource: source, source, entities: [], pivotWorld: frame.pivotWorld }
  const actor = changed.get(primaryRoot.id) ?? primaryRoot
  const nextLevel = { ...level, entities: level.entities.map(entity => changed.get(entity.id) ?? entity) }
  const candidate = { ...source, levels: source.levels.map(item => item === level ? nextLevel : item) }
  assertGameProject(candidate)
  if (request.kind === 'pivot') return {
    baseSource: source, source: candidate, entities: [], pivotWorld: gameManipulationPivotWorld(actor, frame.world),
  }

  const worlds = gameWorldMatrices(nextLevel)
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const entities = gameEntitySubtree(nextLevel, Array.from(changed.keys())).map(entity => {
    const resolved = resolveGameWorldEntity(entity, worlds.get(entity.id)!, definitions.get(entity.definitionId ?? ''))
    for (const component of resolved.components) {
      if (component.type === 'boxCollider2d' || component.type === 'trigger2d') gameWorldBoxSize(component, resolved)
    }
    return resolved
  })
  return { baseSource: source, source: candidate, entities, pivotWorld: gameManipulationPivotWorld(actor, worlds.get(actor.id)!),
    ...(mirrorLine && { mirrorLine }) }
}
