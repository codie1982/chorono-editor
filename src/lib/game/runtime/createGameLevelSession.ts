import { GameDataState, type GameDataField, type GameDataSnapshot } from '../data/gameData'
import { resolveLevelEntities } from '../project'
import { describeGameParameterIssues, prepareGameParameters } from '../parameters/authoring'
import { compileGameBehaviors } from '../behavior/compiler'
import type { GameBehaviorExecutable } from '../behavior/engine'
import type { GameInputMap } from '../input/gameInputMap'
import { describeLevelEmitterIssues } from '../particles/gameParticleEmitter'
import { describeGameCameraFollowIssue } from '../render/gameCamera2DSource'
import { describeLevelLayerVisualIssues } from '../gameLayerSource'
import { gameTileMapWorldVisuals } from '../tilemap/tileMapWorld'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { prepareGameBehaviorSpatial } from './GameBehaviorSpatial'
import { GameSession, type GameCameraDesign } from './GameSession'
import { prepareGameWorldAnimations } from './GameWorldAnimations'

interface LevelStart {
  spawnId?: string
  health?: number
  consumed?: readonly string[]
  data?: GameDataSnapshot
}

/** Find a level and resolve its persisted definitions and local poses into one detached world. */
function resolveGameLevel(source: GameProjectSourceV1, levelId: string): Level {
  const level = source.levels.find(candidate => candidate.id === levelId)
  if (!level) throw new Error(`Missing Game level ${levelId}.`)
  const [issue] = describeGameParameterIssues(source, level)
  if (issue) throw new Error(issue)
  const resolved = resolveLevelEntities(source, level)
  const tileVisuals = gameTileMapWorldVisuals(level)
  return tileVisuals.length ? { ...resolved, entities: [...tileVisuals, ...resolved.entities] } : resolved
}

/** Locate the player by its resolved component role, including inherited definitions. */
function gamePlayer(level: Level): SceneEntity | undefined {
  return level.entities.find(entity => entity.components.some(component => component.type === 'player2d'))
}

/** Create detached world poses at an explicit spawn, including the player's
 * attachments. The persisted level and spawn are left untouched. */
function placeAtSpawn(level: Level, spawnId: string): Level {
  const spawn = level.spawns.find(candidate => candidate.id === spawnId)
  if (!spawn) throw new Error(`Missing spawn ${spawnId} in ${level.name}.`)
  const player = gamePlayer(level)
  if (!player) throw new Error(`No player for spawn ${spawn.name} in ${level.name}.`)
  const dx = spawn.x - player.transform.x, dy = spawn.y - player.transform.y
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  const followsPlayer = (entity: SceneEntity): boolean => {
    let current: SceneEntity | undefined = entity
    while (current) {
      if (current.id === player.id) return true
      current = current.parentId ? entities.get(current.parentId) : undefined
    }
    return false
  }
  return { ...level, entities: level.entities.map(entity => followsPlayer(entity)
    ? { ...entity, transform: { ...entity.transform, x: entity.transform.x + dx, y: entity.transform.y + dy } }
    : entity) }
}

/** Prepare an isolated, paused candidate from resolved poses and an optional explicit spawn. */
function createResolvedSession(source: GameProjectSourceV1, level: Level, start: LevelStart, executable?: GameBehaviorExecutable,
  inputMap?: GameInputMap, cameraDesign?: GameCameraDesign, fields?: readonly GameDataField[]): GameSession {
  const cameraIssue = describeGameCameraFollowIssue(level)
  if (cameraIssue) throw new Error(cameraIssue)
  const [emitterIssue] = describeLevelEmitterIssues(level, executable?.compositionSources)
  if (emitterIssue) throw new Error(emitterIssue)
  const [layerIssue] = describeLevelLayerVisualIssues(level, executable?.compositionSources)
  if (layerIssue) throw new Error(layerIssue)
  const world = start.spawnId === undefined ? level : placeAtSpawn(level, start.spawnId)
  const configuration = {
    graphs: source.behaviorGraphs ?? [],
    bindings: world.behaviors ?? [],
    initialHealth: start.health ?? level.initialHealth,
    initialConsumed: start.consumed,
    gameData: new GameDataState(fields, start.data),
  }
  const authored = source.levels.find(candidate => candidate.id === level.id)!
  const parameters = prepareGameParameters(source, authored)
  const bindings = compileGameBehaviors({ ...world, parameters }, configuration, executable?.programs)
  // Keep sockets and placed members pinned even during a compatible v1 → v2 Reload.
  const animations = prepareGameWorldAnimations(world, executable, bindings)
  let spatial: ReturnType<typeof prepareGameBehaviorSpatial> | undefined
  try {
    if (bindings.size) spatial = prepareGameBehaviorSpatial(source, authored, world, bindings, executable, animations)
    return new GameSession(world, configuration, executable, { spatial, bindings, animations, inputMap, cameraDesign, parameters })
  } catch (cause) {
    spatial?.dispose()
    animations?.dispose()
    throw cause
  }
}

/** Prepare a paused session at authored poses, or at a required explicit spawn
 * for level transitions and checkpoint restore. Callers retain the previous
 * world until admission and their own visual staging succeed. Use the owning
 * Game's map and camera design explicitly because a Level can belong to
 * several Games with different authored settings. */
export function createGameLevelSession(source: GameProjectSourceV1, levelId: string, start: LevelStart = {},
  executable?: GameBehaviorExecutable, inputMap?: GameInputMap, cameraDesign?: GameCameraDesign, fields?: readonly GameDataField[]): GameSession {
  return createResolvedSession(source, resolveGameLevel(source, levelId), start, executable, inputMap, cameraDesign, fields)
}

/** Start a saved Game entry. An explicit spawn must have a resolved player.
 * Legacy entries use the first spawn when a player is present, leaving unused
 * spawns in playerless levels available for future authoring.
 * Use the launching Game's input map and camera design for this session. */
export function createGameLevelEntrySession(source: GameProjectSourceV1, levelId: string, executable?: GameBehaviorExecutable,
  inputMap?: GameInputMap, cameraDesign?: GameCameraDesign, explicitSpawnId?: string, fields?: readonly GameDataField[]): {
  session: GameSession
  spawnId?: string
} {
  const level = resolveGameLevel(source, levelId)
  const firstSpawn = level.spawns[0]
  const spawnId = explicitSpawnId ?? (firstSpawn && gamePlayer(level) ? firstSpawn.id : undefined)
  return { session: createResolvedSession(source, level, { spawnId }, executable, inputMap, cameraDesign, fields), spawnId }
}
