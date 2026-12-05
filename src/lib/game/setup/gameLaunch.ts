import type { GameDefinition, GameProjectSourceV1, Level } from '../types'
import { gameEntryFlowTarget, retargetGameEntryFlow, type GameEntryFlowV1 } from './gameEntryFlow'
import type { GameDisplaySettings } from './gameSettings'

interface GameLaunch {
  readonly game: GameDefinition
  readonly level: Level
  readonly display?: GameDisplaySettings
  readonly flow?: GameEntryFlowV1
}

/** Resolve a saved game entry by stable ID. A string selects an explicit level
 * for existing package callers. Invalid links fail before resource acquisition. */
export function resolveGameLaunch(project: GameProjectSourceV1, target: { gameId: string } | string): GameLaunch {
  const game = typeof target === 'string'
    ? project.games.find(item => item.levelIds.includes(target))
    : project.games.find(item => item.id === target.gameId)
  if (!game) throw new Error('The starting level does not belong to a game.')
  const flow = typeof target === 'string' && game.entryFlow
    ? retargetGameEntryFlow(game.entryFlow, target) : game.entryFlow
  const levelId = typeof target === 'string' ? target : flow ? gameEntryFlowTarget(flow) : game.entryLevelId
  const level = game.levelIds.includes(levelId) && project.levels.find(item => item.id === levelId)
  if (!level) {
    const source = flow ? `EntryFlow ${flow.id} · Load Level (${flow.loadLevel.id}): ` : ''
    throw new Error(`${source}Missing Game level ${levelId}.`)
  }
  return { game, level, display: game.settings?.display, flow }
}
