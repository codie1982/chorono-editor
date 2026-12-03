import { addGameComponents, GAME_COMPONENT_FIELDS, GAME_PLAYER_BOX_SIZE } from '@/lib/game/componentRegistry'
import { createEmptyGameProject, reparentGameEntity } from '@/lib/game/project'
import type { GameComponent, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'

export const GAME_COMPOSITION_DRAG_TYPE = 'application/x-chorono-composition-id'
export const GAME_ENTITY_DRAG_TYPE = 'application/x-chorono-game-entity'
export const GAME_LEVEL_SIZE = { width: 960, height: 540 } as const
export const GAME_ENTITY_SIZE = {
  player: GAME_PLAYER_BOX_SIZE,
  wallWidth: GAME_COMPONENT_FIELDS['boxCollider2d.width'].defaultValue,
  wallHeight: GAME_COMPONENT_FIELDS['boxCollider2d.height'].defaultValue,
  sensorWidth: GAME_COMPONENT_FIELDS['trigger2d.width'].defaultValue,
  sensorHeight: GAME_COMPONENT_FIELDS['trigger2d.height'].defaultValue,
} as const
export const GAME_PLAYER_SPEED = GAME_COMPONENT_FIELDS['player2d.speed'].defaultValue

export type GameCompositionOption = Readonly<{ id: string; name: string; width?: number; height?: number }>
export type GameSourceEdit = (label: string, update: (source: GameProjectSourceV1 | undefined) => GameProjectSourceV1) => boolean | void
export type GamePlacement = Readonly<{ x: number; y: number }>
export type GameEntityPreset = 'empty' | 'player' | 'wall' | 'sensor' | GameCompositionOption

/** Validate the visible Game name before applying a source command. */
export function validGameName(value: string): string {
  const name = value.trim()
  if (!name || name.length > 80) throw new Error('Enter a name between 1 and 80 characters.')
  return name
}

/** Create an empty, editable level with a named spawn in 2D design units. */
export function createGameLevel(index: number, requestedName = `Level ${index + 1}`): Level {
  return {
    id: crypto.randomUUID(),
    name: validGameName(requestedName),
    ...GAME_LEVEL_SIZE,
    entities: [],
    spawns: [{ id: crypto.randomUUID(), name: 'Start', x: 160, y: GAME_LEVEL_SIZE.height / 2 }],
    exits: [],
  }
}

/** Include a newly created level in the current game, or create the first game with it as the entry. */
export function addGameLevel(source: GameProjectSourceV1 | undefined, level: Level, currentLevelId?: string): GameProjectSourceV1 {
  const project = source ?? createEmptyGameProject()
  const game = project.games.find(item => currentLevelId && item.levelIds.includes(currentLevelId)) ?? project.games[0]
  return {
    ...project,
    levels: [...project.levels, level],
    games: game
      ? project.games.map(item => item === game ? { ...item, levelIds: [...item.levelIds, level.id] } : item)
      : [{ id: crypto.randomUUID(), name: 'Game', levelIds: [level.id], entryLevelId: level.id }],
  }
}

/** Replace one source level, preserving other levels and prior state for editor history. */
export function editGameLevel(source: GameProjectSourceV1 | undefined, id: string, edit: (level: Level) => Level): GameProjectSourceV1 {
  const project = source ?? createEmptyGameProject()
  const level = project.levels.find(item => item.id === id)
  if (!level) return project
  const updated = edit(level)
  return updated === level ? project : { ...project, levels: project.levels.map(item => item === level ? updated : item) }
}

/** Create a starter object from ordinary components. Coordinates are level-local design units. */
export function createGameEntity(level: Level, kind: GameEntityPreset, placement?: GamePlacement, requestedName?: string): SceneEntity {
  let name: string
  let components: readonly GameComponent[]
  const createId = () => crypto.randomUUID()
  let position: GamePlacement = { x: level.width / 2, y: level.height / 2 }
  if (kind === 'empty') {
    name = 'Object'
    components = []
  } else if (kind === 'player') {
    name = 'Player'
    position = level.spawns[0] ?? position
    components = addGameComponents([], 'player2d', createId)
  } else if (kind === 'wall') {
    name = 'Wall'
    const offset = 72 + level.entities.filter(entity => entity.name.startsWith('Wall')).length * 52
    position = { ...position, y: Math.min(level.height, offset) }
    components = addGameComponents([], 'boxCollider2d', createId)
  } else if (kind === 'sensor') {
    name = 'Sensor'
    position = { ...position, x: level.width * 0.75 }
    components = addGameComponents([], 'trigger2d', createId)
  } else {
    name = kind.name
    components = addGameComponents([], 'visual2d', createId, kind.id)
  }
  const point = placement ?? position
  return { id: createId(), name: requestedName === undefined ? name : validGameName(requestedName),
    transform: { x: point.x, y: point.y, rotation: 0, scaleX: 1, scaleY: 1 }, components }
}

/** Remove one level and update game membership atomically. Incoming exits
 * retain their IDs and missing targets so the author can repair or undo them.
 */
export function deleteGameLevel(source: GameProjectSourceV1, levelId: string): GameProjectSourceV1 {
  if (!source.levels.some(level => level.id === levelId)) return source
  const key = 'level/' + levelId
  const libraryFolders = source.libraryFolders?.[key]
    ? Object.fromEntries(Object.entries(source.libraryFolders).filter(([item]) => item !== key)) : source.libraryFolders
  return { ...source, ...(libraryFolders && { libraryFolders }), levels: source.levels.filter(level => level.id !== levelId), games: source.games.flatMap(game => {
    if (!game.levelIds.includes(levelId)) return [game]
    const levelIds = game.levelIds.filter(id => id !== levelId)
    return levelIds.length ? [{ ...game, levelIds, entryLevelId: game.entryLevelId === levelId ? levelIds[0] : game.entryLevelId }] : []
  }) }
}

/** Delete one object and the exit/binding records it owns. Directly attached
 * children retain their world poses under its parent. If any pose requires
 * shear, the operation throws before returning a different source record.
 */
export function deleteGameEntity(level: Level, entityId: string): Level {
  const entity = level.entities.find(item => item.id === entityId)
  if (!entity) return level
  const children = level.entities.filter(item => item.parentId === entityId)
  const detached = children.reduce((current, child) => reparentGameEntity(current, child.id, entity.parentId), level)
  return {
    ...detached,
    entities: detached.entities.filter(item => item.id !== entityId),
    exits: detached.exits.filter(exit => exit.entityId !== entityId),
    behaviors: detached.behaviors?.filter(binding => binding.entityId !== entityId),
  }
}

/** Remove a spawn while keeping its incoming level exits repairable by ID. */
export function deleteGameSpawn(level: Level, spawnId: string): Level {
  return level.spawns.some(spawn => spawn.id === spawnId)
    ? { ...level, spawns: level.spawns.filter(spawn => spawn.id !== spawnId) }
    : level
}
