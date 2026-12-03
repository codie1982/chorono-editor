import type { GameDefinition, GameProjectSourceV1, Level } from '../types'
import type { GameDisplaySettings } from './gameSettings'

interface GameLaunch {
  readonly game: GameDefinition
  readonly level: Level
  readonly display?: GameDisplaySettings
}

/** Resolve a saved game entry by stable ID. A string selects an explicit level
 * for existing package callers. Invalid links fail before resource acquisition. */
export function resolveGameLaunch(project: GameProjectSourceV1, target: { gameId: string } | string): GameLaunch {
  const game = typeof target === 'string'
    ? project.games.find(item => item.levelIds.includes(target))
    : project.games.find(item => item.id === target.gameId)
  if (!game) throw new Error('The starting level does not belong to a game.')
  const levelId = typeof target === 'string' ? target : game.entryLevelId
  const level = game.levelIds.includes(levelId) && project.levels.find(item => item.id === levelId)
  if (!level) throw new Error(`Missing Game level ${levelId}.`)
  return { game, level, display: game.settings?.display }
}
