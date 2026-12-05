import type { GameDefinition, GameProjectSourceV1, Level } from '../types'
import { gameEntryFlowTarget, gameEntrySpawnIssue, retargetGameEntryFlow, type GameEntryFlowV1 } from './gameEntryFlow'
import type { GameDisplaySettings } from './gameSettings'

interface GameLaunch {
  readonly game: GameDefinition
  readonly level: Level
  readonly spawnId?: string
  readonly display?: GameDisplaySettings
  readonly flow?: GameEntryFlowV1
}

/** Resolve a saved game entry by stable ID. A string selects an explicit level
 * for existing package callers. The explicit spawn is validated in the chosen
 * level before resource acquisition. The runtime owns automatic placement. */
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
  const spawnIssue = gameEntrySpawnIssue(flow, level)
  if (spawnIssue) throw new Error(spawnIssue)
  const spawnId = flow?.loadLevel.spawnId
  return { game, level, display: game.settings?.display, flow, ...(spawnId !== undefined && { spawnId }) }
}
