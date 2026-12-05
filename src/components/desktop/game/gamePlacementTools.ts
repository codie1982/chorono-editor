import { GAME_TRANSFORM_FIELDS } from '@/lib/game/componentRegistry'
import { gameEntitySubtree, gameWorldMatrices, resolveLevelEntities } from '@/lib/game/project'
import { gameWorldBoxSize } from '@/lib/game/runtime'
import { planGameSceneTransform, type GameTransformTarget } from '@/lib/game/sceneTransforms'
import type { GameProjectSourceV1, SceneEntity } from '@/lib/game/types'
import { assertGameProject, GAME_LEVEL_ENTITY_LIMIT } from '@/lib/game/validation'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { duplicateGameObjectAtTransforms } from './cloneGameRecords'

export const GAME_PLACEMENT_COUNT_LIMIT = 64
export const GAME_PLACEMENT_DISTANCE_LIMIT = GAME_TRANSFORM_FIELDS.x.max

export type GamePlacementRequest =
  | { kind: 'clone'; offset: number }
  | { kind: 'array'; count: number; axis: 'x' | 'y'; spacing: number }
  | { kind: 'mirror'; axis: 'x' | 'y'; pivot: 'selection' | 'world' }

/** A staged, validated editor change. The ghost Actors use the resolved world
 * pose and components of the exact source candidate. The caller must check
 * baseSource at command execution, then publish source in one history entry.
 */
export interface GamePlacementPlan {
  readonly baseSource: GameProjectSourceV1
  readonly source: GameProjectSourceV1
  readonly levelId: string
  readonly entityId: string
  readonly rootId: string
  readonly entities: readonly SceneEntity[]
  readonly totalActors: number
  readonly newActors: number
  readonly newColliders: number
  readonly mirrorLine?: { readonly axis: 'x' | 'y'; readonly position: number }
}

/** Plan a linked clone, a linear array, or a reflection of independent Actors
 * and their attachments. Distances and mirror lines use world design units.
 * Count includes the source; each new subtree keeps its external references.
 * Mirroring edits the same Actor records and fails for unrepresentable local
 * TRS or unsupported world collision shapes. No source or history is mutated.
 */
export function planGamePlacement(source: GameProjectSourceV1, levelId: string, target: GameTransformTarget,
  request: GamePlacementRequest): GamePlacementPlan {
  if (request.kind === 'mirror') {
    const candidate = planGameSceneTransform(source, levelId, target, { ...request, kind: 'reflect' })
    const entityId = typeof target === 'string' ? target : target.primaryId
    return {
      ...candidate, levelId, entityId, rootId: entityId, totalActors: candidate.entities.length, newActors: 0, newColliders: 0,
    }
  }
  if (typeof target !== 'string') throw new Error('Select one Actor to make linked copies.')
  const entityId = target
  const level = source.levels.find(candidate => candidate.id === levelId)
  if (!level) throw new Error('The level is no longer available.')
  const entity = level.entities.find(candidate => candidate.id === entityId)
  if (!entity) throw new Error('The Actor is no longer available.')
  const selected = gameEntitySubtree(level, entityId)
  const worldMatrices = gameWorldMatrices(level)
  const parentInverse = entity.parentId ? worldMatrices.get(entity.parentId)!.invert() : Matrix2D.identity()

  const count = request.kind === 'array' ? request.count : 2
  const distance = request.kind === 'array' ? request.spacing : request.offset
  if (!Number.isSafeInteger(count) || count < 2 || count > GAME_PLACEMENT_COUNT_LIMIT) {
    throw new Error(`Count must be a whole number between 2 and ${GAME_PLACEMENT_COUNT_LIMIT}.`)
  }
  if (!Number.isFinite(distance) || distance < 1 || distance > GAME_PLACEMENT_DISTANCE_LIMIT) {
    throw new Error(`Distance must be between 1 and ${GAME_PLACEMENT_DISTANCE_LIMIT} design units.`)
  }
  if (level.entities.length + (count - 1) * selected.length > GAME_LEVEL_ENTITY_LIMIT) {
    throw new Error(`This operation exceeds the level's ${GAME_LEVEL_ENTITY_LIMIT} Actor limit.`)
  }
  const axis = request.kind === 'array' ? request.axis : 'x'
  const step = parentInverse.applyToVector({ x: axis === 'x' ? distance : 0, y: axis === 'y' ? distance : 0 })
  const transforms = Array.from({ length: count - 1 }, (_, index) => ({ ...entity.transform,
    x: entity.transform.x + step.x * (index + 1), y: entity.transform.y + step.y * (index + 1),
  }))
  const { source: candidate, copies } = duplicateGameObjectAtTransforms(source, levelId, entityId, transforms)
  assertGameProject(candidate)
  const resolved = resolveLevelEntities(candidate, candidate.levels.find(current => current.id === levelId)!)
  const entities = resolved.entities.slice(level.entities.length)
  let boxes = 0
  for (const actor of entities) {
    for (const component of actor.components) {
      if (component.type !== 'boxCollider2d' && component.type !== 'trigger2d') continue
      gameWorldBoxSize(component, actor)
      boxes++
    }
  }
  return {
    baseSource: source, source: candidate, levelId, entityId, rootId: request.kind === 'clone' ? copies[0] : entityId,
    entities, newActors: entities.length, totalActors: selected.length + entities.length, newColliders: boxes,
  }
}
