import { addGameComponents, createGameShapeComponents, GAME_COMPONENT_FIELDS, GAME_PLAYER_BOX_SIZE, GAME_SHAPE_2D_KIND_LABELS } from '@/lib/game/componentRegistry'
import type { GameEditorStartupEdit } from '@/lib/editor/session/GameWorkspace'
import { createEmptyGameProject, reparentGameEntity, resolveGameComponents } from '@/lib/game/project'
import { createGameCamera2D } from '@/lib/game/render/gameCamera2D'
import { createGameEntryFlow } from '@/lib/game/setup/gameEntryFlow'
import { gameSetupPhysics, type GameSetupRequest } from '@/lib/game/setup/gameSettings'
import type { GameComponent, GameLevelProfile, GameProjectSourceV1, GameShape2DKind, GameSideScrollerPhysics2D, GameVisual2D, Level, SceneEntity } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'

export const GAME_COMPOSITION_DRAG_TYPE = 'application/x-chorono-composition-id'
export const GAME_SPRITE_DRAG_TYPE = 'application/x-chorono-game-sprite-id'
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

export type GameCompositionOption = Readonly<{
  id: string
  name: string
  width?: number
  height?: number
  externalFileName?: string
  source?: ChronoScene
  emitters?: readonly { id: string; name: string }[]
}>
export type GameSourceEdit = (label: string, update: (source: GameProjectSourceV1 | undefined) => GameProjectSourceV1,
  startup?: GameEditorStartupEdit) => boolean | void
export type GamePlacement = Readonly<{ x: number; y: number }>
export type GameEntityPreset = 'empty' | 'player' | 'wall' | 'sensor' | 'light2d' | (GameCompositionOption & { readonly emitterLayerId?: string })
  | { readonly shape: GameShape2DKind }

/** Validate the visible Game name before applying a source command. */
export function validGameName(value: string): string {
  const name = value.trim()
  if (!name || name.length > 80) throw new Error('Enter a name between 1 and 80 characters.')
  return name
}

/** Create a planar level with a saved orthographic camera initially framing
 * its full area. The display ratio determines the initial vertical coverage.
 * Ordinary levels include a Start spawn, which templates can omit. */
export function createGameLevel(index: number, requestedName = `Level ${index + 1}`,
  { startSpawn = true, design = GAME_LEVEL_SIZE, profile = '2d', physics2d }: {
    startSpawn?: boolean; design?: { width: number; height: number }; profile?: GameLevelProfile; physics2d?: GameSideScrollerPhysics2D
  } = {}): Level {
  return {
    id: crypto.randomUUID(),
    name: validGameName(requestedName),
    ...GAME_LEVEL_SIZE,
    profile,
    ...(physics2d && { physics2d: { ...physics2d } }),
    camera2d: createGameCamera2D(crypto.randomUUID(), GAME_LEVEL_SIZE, design, profile),
    entities: [],
    spawns: startSpawn ? [{ id: crypto.randomUUID(), name: 'Start', x: 160, y: GAME_LEVEL_SIZE.height / 2 }] : [],
    exits: [],
  }
}

/** Build the selected starter from ordinary editable objects. The Side
 * Scroller spawn aligns the player's collider bottom with the floor top so
 * game tick zero reports support before accepting the first Jump action. */
export function createGameStarterLevel(index: number, request: GameSetupRequest): Level {
  const sideScroller = request.template === 'side-scroller'
  const initial = createGameLevel(index, undefined, {
    startSpawn: request.template !== 'blank-2d', design: request.display,
    profile: request.defaultLevelProfile, physics2d: gameSetupPhysics(request),
  })
  if (request.template === 'blank-2d') return initial
  if (!sideScroller) return { ...initial, entities: [createGameEntity(initial, 'player')] }
  const floorTop = Math.round(initial.height * 0.78)
  const height = 32
  const width = initial.width - 80
  const [start] = initial.spawns
  const spawn = { ...start, y: floorTop - GAME_ENTITY_SIZE.player / 2 }
  const ground = createGameEntity(initial, { shape: 'rectangle' }, { x: initial.width / 2, y: floorTop + height / 2 }, 'Ground')
  return { ...initial, spawns: [spawn], entities: [createGameEntity(initial, 'player', spawn),
    { ...ground, components: ground.components.map(component => component.type === 'shape2d'
      ? { ...component, width, height, color: '#519795' }
      : component.type === 'boxCollider2d' ? { ...component, width, height } : component) }] }
}

/** Include a level in the explicitly selected Game, or resolve the old level owner's Game.
 * With no Games, create the first Game with this level as its entry. */
export function addGameLevel(source: GameProjectSourceV1 | undefined, level: Level, currentLevelId?: string, currentGameId?: string): GameProjectSourceV1 {
  const project = source ?? createEmptyGameProject()
  const game = project.games.find(item => item.id === currentGameId)
    ?? project.games.find(item => currentLevelId && item.levelIds.includes(currentLevelId)) ?? project.games[0]
  const gameId = game?.id ?? crypto.randomUUID()
  return {
    ...project,
    levels: [...project.levels, level],
    games: game
      ? project.games.map(item => item === game ? { ...item, levelIds: [...item.levelIds, level.id] } : item)
      : [{ id: gameId, name: 'Game', levelIds: [level.id], entryLevelId: level.id, entryFlow: createGameEntryFlow(gameId, level.id) }],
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
  } else if (kind === 'light2d') {
    name = 'Point Light 2D'
    components = addGameComponents([], 'light2d', createId)
  } else if ('shape' in kind) {
    name = GAME_SHAPE_2D_KIND_LABELS[kind.shape]
    components = createGameShapeComponents(kind.shape, createId)
  } else {
    name = kind.name
    const emitterLayerId = kind.emitterLayerId ?? kind.emitters?.[0]?.id
    if (emitterLayerId && !kind.emitters?.some(layer => layer.id === emitterLayerId)) throw new Error('Choose an available emitter layer.')
    components = addGameComponents([], 'visual2d', createId, kind.id)
      .map(component => component.type === 'visual2d' && emitterLayerId ? { ...component, emitterLayerId } : component)
  }
  const point = placement ?? position
  return { id: createId(), name: requestedName === undefined ? name : validGameName(requestedName),
    transform: { x: point.x, y: point.y, rotation: 0, scaleX: 1, scaleY: 1 }, components }
}

export type GameEmitterLink = Pick<GameVisual2D, 'compositionId'> & { readonly emitterLayerId: string }

/** Relink only the selected Actor's visual. The previous link guards against
 * stale editors. A shared visual becomes a local override with a new identity;
 * existing local visuals keep their identity. The source is admitted by the caller. */
export function relinkGameActorEmitter(source: GameProjectSourceV1, levelId: string,
  previous: GameEmitterLink & { actorId: string }, next: GameEmitterLink): GameProjectSourceV1 {
  return editGameLevel(source, levelId, level => {
    const actor = level.entities.find(item => item.id === previous.actorId)
    const definition = source.definitions.find(item => item.id === actor?.definitionId)
    const visual = actor && resolveGameComponents(actor, definition).find(component => component.type === 'visual2d')
    if (!actor || !visual || visual.compositionId !== previous.compositionId || visual.emitterLayerId !== previous.emitterLayerId) {
      throw new Error('The Particle Emitter link changed. Reopen its current source.')
    }
    if (visual.compositionId === next.compositionId && visual.emitterLayerId === next.emitterLayerId) return level
    const local = actor.components.find(component => component.type === 'visual2d')
    const replacement = { ...visual, ...next, id: local?.id ?? crypto.randomUUID() }
    const components = local ? actor.components.map(component => component === local ? replacement : component) : [...actor.components, replacement]
    const differences = actor.componentFieldOverrides?.filter(patch => patch.field !== 'visual2d.compositionId')
    return { ...level, entities: level.entities.map(item => item === actor ? { ...actor, components,
      componentFieldOverrides: differences?.length ? differences : undefined } : item) }
  })
}

/** Remove one level and update game membership atomically. A typed game
 * requires an explicit new entry before removing its current target.
 * Incoming exits retain their IDs for later repair or Undo.
 */
export function deleteGameLevel(source: GameProjectSourceV1, levelId: string): GameProjectSourceV1 {
  const level = source.levels.find(level => level.id === levelId)
  if (!level) return source
  const entryOwner = source.games.find(game => game.entryFlow?.loadLevel.levelId === levelId && game.levelIds.length > 1)
  if (entryOwner) throw new Error(`Choose another runtime entry in ${entryOwner.name}'s Game Settings before deleting this level.`)
  const removedFolders = new Set([`level/${levelId}`, ...(level.tileMaps ?? []).map(map => `tile-map/${map.id}`)])
  const libraryFolders = source.libraryFolders && Object.fromEntries(Object.entries(source.libraryFolders)
    .filter(([key]) => !removedFolders.has(key)))
  return { ...source, ...(libraryFolders && { libraryFolders }), levels: source.levels.filter(level => level.id !== levelId), games: source.games.flatMap(game => {
    if (!game.levelIds.includes(levelId)) return [game]
    const levelIds = game.levelIds.filter(id => id !== levelId)
    return levelIds.length ? [{ ...game, levelIds, entryLevelId: game.entryLevelId === levelId ? levelIds[0] : game.entryLevelId }] : []
  }) }
}

/** Delete an object, its owned Assembly and Prefab members, their routes and
 * bindings. Other children keep their world poses under the former parent. */
export function deleteGameEntity(level: Level, entityId: string): Level {
  const entity = level.entities.find(item => item.id === entityId)
  if (!entity) return level
  if (entity.assemblyMember) throw new Error('Remove an assembly member through Object Workshop, or unpack its assembly first.')
  const deleted = new Set([entityId, ...level.entities.filter(item => item.assemblyMember?.rootId === entityId
    || item.prefabMember?.rootId === entityId).map(item => item.id)])
  const children = level.entities.filter(item => item.parentId && deleted.has(item.parentId) && !deleted.has(item.id))
  const detached = children.reduce((current, child) => reparentGameEntity(current, child.id, entity.parentId), level)
  return {
    ...detached,
    entities: detached.entities.filter(item => !deleted.has(item.id)),
    exits: detached.exits.filter(exit => !deleted.has(exit.entityId)),
    behaviors: detached.behaviors?.filter(binding => !deleted.has(binding.entityId)),
  }
}

/** Remove a spawn while keeping its incoming level exits repairable by ID. */
export function deleteGameSpawn(level: Level, spawnId: string): Level {
  return level.spawns.some(spawn => spawn.id === spawnId)
    ? { ...level, spawns: level.spawns.filter(spawn => spawn.id !== spawnId) }
    : level
}
