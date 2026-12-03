import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Level, SceneEntity } from '../types'
import type { GameSensor } from './contacts'
import { expandedGameBox, strictlyInsideBox } from './kinematicCollision'

interface BoxSize {
  readonly width: number
  readonly height: number
}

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
  readonly collider?: BoxSize
  readonly trigger?: BoxSize
  readonly isPlayer: boolean
  readonly velocity?: Readonly<Vec2>
  readonly hidden?: boolean
  readonly doorProgress?: number
  readonly doorAngleDegrees?: number
}

/** Prepare immutable geometry from an already resolved Level. Parent links
 * describe attachment only. Their transforms have already been composed into
 * Level space. This profile has one moving player and fixed box/trigger shapes.
 * Fail before starting on unresolved geometry, invalid bounds or overlap.
 */
export function prepareGameLevel(level: Level, absentActors: readonly string[] = []) {
  if (!Number.isFinite(level.width) || !Number.isFinite(level.height) || level.width <= 0 || level.height <= 0) {
    throw new RangeError('Game level dimensions must be positive and finite.')
  }
  const actors: GameActorFrame[] = []
  let player: { index: number; speed: number; collider: BoxSize } | undefined
  const priorities = new Map<string, number>()
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  if (entities.size !== level.entities.length) throw new Error('Game actor IDs must be unique.')
  for (const entity of level.entities) {
    const base = entity.transform
    if (![base.x, base.y, base.rotation, base.scaleX, base.scaleY].every(Number.isFinite) || !base.scaleX || !base.scaleY) {
      throw new Error(`Invalid game transform: ${entity.name}.`)
    }
    const visual = entity.components.find(component => component.type === 'visual2d')
    const solid = entity.components.find(component => component.type === 'boxCollider2d')
    const trigger = entity.components.find(component => component.type === 'trigger2d')
    const controller = entity.components.find(component => component.type === 'player2d')
    const collider = solid && scaledBoxSize(solid, entity)
    const triggerSize = trigger && scaledBoxSize(trigger, entity)
    if (trigger) {
      if (!Number.isFinite(trigger.priority)) throw new Error(`Invalid trigger priority: ${entity.name}.`)
      priorities.set(entity.id, trigger.priority)
    }
    if (controller) {
      if (player) throw new Error('The first Game 2D profile supports a single player.')
      if (!collider) throw new Error(`The player needs a Box Collider 2D: ${entity.name}.`)
      if (!Number.isFinite(controller.speed) || controller.speed < 0) throw new Error(`Invalid player speed: ${entity.name}.`)
      player = { index: actors.length, speed: controller.speed, collider }
    }
    actors.push({
      id: entity.id, name: entity.name, ...base, compositionId: visual?.compositionId,
      collider, trigger: triggerSize, isPlayer: !!controller, ...(controller ? { velocity: { x: 0, y: 0 } } : {}),
    })
  }
  const movedIds = new Set<string>()
  const solidActors = new Map<string, ReturnType<typeof expandedGameBox>>()
  const borders: ReturnType<typeof expandedGameBox>[] = []
  const sensors: GameSensor[] = []
  if (player) {
    const actor = actors[player.index]
    const { width, height } = player.collider
    if (actor.x < width / 2 || actor.x > level.width - width / 2
      || actor.y < height / 2 || actor.y > level.height - height / 2) {
      throw new Error('The player starts outside the level bounds.')
    }
    for (const entity of level.entities) {
      if (isAttachedTo(entity, actor.id, entities)) movedIds.add(entity.id)
    }
    for (const shape of actors) {
      if (movedIds.has(shape.id)) {
        if (shape.trigger || (!shape.isPlayer && shape.collider)) {
          throw new Error(`Moving trigger or secondary collider is unsupported: ${shape.name}.`)
        }
      } else {
        if (shape.collider) solidActors.set(shape.id, expandedGameBox(shape, shape.collider.width, shape.collider.height, width, height))
        if (shape.trigger) sensors.push({
          id: shape.id, worldBox: expandedGameBox(shape, shape.trigger.width, shape.trigger.height, width, height),
          priority: priorities.get(shape.id)!,
        })
      }
    }
    borders.push(
      expandedGameBox({ x: -.5, y: level.height / 2 }, 1, level.height, width, height),
      expandedGameBox({ x: level.width + .5, y: level.height / 2 }, 1, level.height, width, height),
      expandedGameBox({ x: level.width / 2, y: -.5 }, level.width, 1, width, height),
      expandedGameBox({ x: level.width / 2, y: level.height + .5 }, level.width, 1, width, height),
    )
    if (Array.from(solidActors).some(([id, box]) => !absentActors.includes(id) && strictlyInsideBox(box, actor))) {
      throw new Error('The player starts inside a solid box.')
    }
  }
  return { actors, solidActors, borders, sensors, player, movedIds }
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

/** A mirrored or half-turn box remains axis aligned. Other rotations and
 * nonfinite or empty extents are unsupported in the initial physical profile.
 */
function scaledBoxSize(box: BoxSize, entity: SceneEntity): BoxSize {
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
