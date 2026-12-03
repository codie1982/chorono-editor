import { resolveLevelEntities } from '../project'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { GameSession } from './GameSession'

interface LevelStart {
  spawnId?: string
  health?: number
  consumed?: readonly string[]
}

/** Create detached world poses at an explicit spawn, including the player's
 * attachments. The persisted level and spawn are left untouched. */
function placeAtSpawn(level: Level, spawnId: string): Level {
  const spawn = level.spawns.find(candidate => candidate.id === spawnId)
  if (!spawn) throw new Error(`Missing spawn ${spawnId} in ${level.name}.`)
  const player = level.entities.find(entity => entity.components.some(component => component.type === 'player2d'))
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

/** Prepare an isolated, paused candidate session. Callers retain the previous
 * world until spawn, collider and graph admission and visual staging succeed. */
export function createGameLevelSession(source: GameProjectSourceV1, levelId: string, start: LevelStart = {}): GameSession {
  const level = source.levels.find(candidate => candidate.id === levelId)
  if (!level) throw new Error(`Missing Game level ${levelId}.`)
  const resolved = resolveLevelEntities(source, level)
  const world = start.spawnId ? placeAtSpawn(resolved, start.spawnId) : resolved
  return new GameSession(world, {
    graphs: source.behaviorGraphs ?? [],
    bindings: world.behaviors ?? [],
    initialHealth: start.health ?? level.initialHealth,
    initialConsumed: start.consumed,
  })
}
