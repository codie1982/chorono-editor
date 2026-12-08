import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { GameAnimationFrameSample } from '../animation/contracts'
import type { GameAssemblySweep } from '../assembly/gameAssemblyMotion'
import { readGameLight2D, readGameShape2D } from '../componentRegistry'
import { assertGameAttachedBoxMotion, gameWorldBoxSize, type GameBoxSize } from '../gameBox2D'
import { assertGameSideScrollerPhysics, gameSideScrollerPlayerSettings, type GameSideScrollerPlayerSettings } from '../physics2d'
import { gameAssemblyActorIds } from '../project'
import { gameTileCollisionRects, gameTileMapVisualId } from '../tilemap/geometry'
import type { GameLight2D, GameShape2D, Level, SceneEntity } from '../types'
import type { GameSensor } from './contacts'
import { expandedGameBox, strictlyInsideBox } from './kinematicCollision'

/** Detached world-space render values. Positions and box dimensions use Level
 * design units, rotation is clockwise degrees, and player velocity is units/s.
 */
export interface GameActorFrame extends Vec2 {
  readonly id: string
  readonly name: string
  readonly x: number
  readonly y: number
  readonly rotation: number
  readonly scaleX: number
  readonly scaleY: number
  readonly compositionId?: string
  readonly sourceLayerId?: string
  readonly shape?: GameShape2D
  readonly light2d?: GameLight2D
  readonly collider?: GameBoxSize
  readonly trigger?: GameBoxSize
  readonly isPlayer: boolean
  readonly assemblyStructure?: boolean
  readonly assemblySweep?: GameAssemblySweep
  readonly velocity?: Readonly<Vec2>
  /** Contact with an enabled top face at the end of the Side Scroller tick. */
  readonly grounded?: boolean
  readonly hidden?: boolean
  readonly doorProgress?: number
  readonly doorAngleDegrees?: number
  readonly hingeAngleDegrees?: number
  readonly animation?: GameAnimationFrameSample
}

/** Stable startup geometry diagnostics used by the player and editor drafts. */
export interface GameStartupIssue {
  readonly key: 'bounds' | `solid:${string}`
  readonly message: string
}

/** Reject the first startup issue for ordinary Play admission. */
function rejectStartupIssue(issue: GameStartupIssue): never { throw new Error(issue.message) }

/** Prepare immutable geometry from an already resolved Level. Parent links
 * describe attachment only. Their transforms have already been composed into
 * Level space. This profile has one moving player and fixed box/trigger shapes.
 * Fail on unresolved geometry. Play rejects invalid player bounds or overlaps.
 * Authoring can observe those startup issues without stopping at the first one.
 */
export function prepareGameLevel(level: Level, absentActors: readonly string[] = [],
  reportStartupIssue: (issue: GameStartupIssue) => void = rejectStartupIssue) {
  if (!Number.isFinite(level.width) || !Number.isFinite(level.height) || level.width <= 0 || level.height <= 0) {
    throw new RangeError('Game level dimensions must be positive and finite.')
  }
  if (level.physics2d !== undefined) assertGameSideScrollerPhysics(level.physics2d)
  const actors: GameActorFrame[] = []
  let player: { index: number; speed: number; collider: GameBoxSize; sideScroller?: GameSideScrollerPlayerSettings } | undefined
  const priorities = new Map<string, number>()
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  const assemblyActors = gameAssemblyActorIds(level.entities)
  if (entities.size !== level.entities.length) throw new Error('Game actor IDs must be unique.')
  for (const entity of level.entities) {
    const base = entity.transform
    if (![base.x, base.y, base.rotation, base.scaleX, base.scaleY].every(Number.isFinite) || !base.scaleX || !base.scaleY) {
      throw new Error(`Invalid game transform: ${entity.name}.`)
    }
    const visual = entity.components.find(component => component.type === 'visual2d')
    const shape = readGameShape2D(entity.components)
    const light2d = readGameLight2D(entity.components)
    const solid = entity.components.find(component => component.type === 'boxCollider2d')
    const trigger = entity.components.find(component => component.type === 'trigger2d')
    const controller = entity.components.find(component => component.type === 'player2d')
    const collider = solid && gameWorldBoxSize(solid, entity)
    const triggerSize = trigger && gameWorldBoxSize(trigger, entity)
    if (trigger) {
      if (!Number.isFinite(trigger.priority)) throw new Error(`Invalid trigger priority: ${entity.name}.`)
      priorities.set(entity.id, trigger.priority)
    }
    if (controller) {
      if (player) throw new Error('The first Game 2D profile supports a single player.')
      if (!collider) throw new Error(`The player needs a Box Collider 2D: ${entity.name}.`)
      if (!Number.isFinite(controller.speed) || controller.speed < 0) throw new Error(`Invalid player speed: ${entity.name}.`)
      player = { index: actors.length, speed: controller.speed, collider,
        ...(level.physics2d && { sideScroller: gameSideScrollerPlayerSettings(controller) }) }
    }
    actors.push({
      id: entity.id, name: entity.name, ...base, compositionId: visual?.compositionId,
      ...(visual?.sourceLayerId && { sourceLayerId: visual.sourceLayerId }),
      ...(shape && { shape }),
      ...(light2d && { light2d }),
      ...(assemblyActors.has(entity.id) && { assemblyStructure: true }),
      collider, trigger: triggerSize, isPlayer: !!controller, ...(controller ? { velocity: { x: 0, y: 0 } } : {}),
    })
  }
  const movedIds = new Set<string>()
  const solidActors = new Map<string, ReturnType<typeof expandedGameBox>>()
  const fixedSolids: ReturnType<typeof expandedGameBox>[] = []
  const sensors: GameSensor[] = []
  if (player) {
    const actor = actors[player.index]
    const { width, height } = player.collider
    if (actor.x < width / 2 || actor.x > level.width - width / 2
      || actor.y < height / 2 || actor.y > level.height - height / 2) {
      reportStartupIssue({ key: 'bounds', message: 'The player starts outside the level bounds.' })
    }
    for (const entity of level.entities) {
      if (isAttachedTo(entity, actor.id, entities)) movedIds.add(entity.id)
    }
    for (const shape of actors) {
      if (movedIds.has(shape.id)) {
        assertGameAttachedBoxMotion(shape)
      } else {
        if (shape.collider) solidActors.set(shape.id, expandedGameBox(shape, shape.collider.width, shape.collider.height, width, height))
        if (shape.trigger) sensors.push({
          id: shape.id, worldBox: expandedGameBox(shape, shape.trigger.width, shape.trigger.height, width, height),
          priority: priorities.get(shape.id)!,
        })
      }
    }
    fixedSolids.push(
      expandedGameBox({ x: -.5, y: level.height / 2 }, 1, level.height, width, height),
      expandedGameBox({ x: level.width + .5, y: level.height / 2 }, 1, level.height, width, height),
      expandedGameBox({ x: level.width / 2, y: -.5 }, level.width, 1, width, height),
      expandedGameBox({ x: level.width / 2, y: level.height + .5 }, level.width, 1, width, height),
    )
    for (const [id, box] of Array.from(solidActors)) {
      if (!absentActors.includes(id) && strictlyInsideBox(box, actor)) {
        reportStartupIssue({ key: `solid:${id}`, message: 'The player starts inside a solid box.' })
      }
    }
    for (const map of level.tileMaps ?? []) {
      for (const tile of gameTileCollisionRects(map)) {
        const box = expandedGameBox(tile, tile.width, tile.height, width, height)
        fixedSolids.push(box)
        if (strictlyInsideBox(box, actor)) {
          reportStartupIssue({ key: `solid:${gameTileMapVisualId(level.id, map.id)}:${tile.index}`,
            message: `The player starts inside TileMap ${map.name} at cell ${tile.index + 1}.` })
        }
      }
    }
  }
  return { actors, solidActors, fixedSolids, sensors, player, movedIds }
}

/** Check one resolved attachment chain. Reject an unresolved or cyclic chain. */
function isAttachedTo(entity: SceneEntity, rootId: string, parents: ReadonlyMap<string, SceneEntity>): boolean {
  let node = entity
  for (let depth = 0; depth <= parents.size; depth++) {
    if (node.id === rootId) return true
    if (!node.parentId) return false
    const parent = parents.get(node.parentId)
    if (!parent) throw new Error(`Unresolved Game actor parent: ${node.parentId}.`)
    node = parent
  }
  throw new Error(`Cyclic Game actor parent: ${entity.id}.`)
}
