import { measureJson } from '../../format/json'
import type { GameProjectSourceV1 } from '../../game/types'
import { assertGameProject } from '../../game/validation'
import type { EditorCommand } from '../commands-keyframe'
import { pushHistory, redoHistory, undoHistory, type HistoryState, type SnapshotHistory } from '../history'

type Source = GameProjectSourceV1 | null
export type GameWorkspace = SnapshotHistory<Source> & { activeLevelId?: string }
const GAME_HISTORY_BUDGET = 8 * 1024 ** 2
const EMPTY_WORKSPACE: GameWorkspace = { present: null, past: [], future: [] }

/** Keep a separate Game history within the one project state, including the
 * undoable transition from a legacy project to its first Game source. */
export function makeGameCommand(label: string, update: (source: GameProjectSourceV1 | undefined) => GameProjectSourceV1): EditorCommand<Source> {
  let previous: Source = null
  return { label, execute(source) {
    previous = source
    const next = update(source ?? undefined)
    if (next !== source) assertGameProject(next)
    return next
  }, undo: () => previous }
}

/** Commit one Game command with the shared snapshot history rules. Trim only
 * farthest undo states so the full workspace stays portable under its cap. */
export function dispatchGameCommand(history: HistoryState, command: EditorCommand<Source>): HistoryState {
  const workspace = history.gameWorkspace ?? EMPTY_WORKSPACE
  const present = command.execute(workspace.present)
  if (present === workspace.present) return history
  const next = pushHistory(workspace, present)
  while (true) {
    try { measureJson(next, { maxBytes: GAME_HISTORY_BUDGET, maxChars: GAME_HISTORY_BUDGET }); break }
    catch (error) {
      if (!(error instanceof RangeError) || !next.past.length) throw error
      next.past = next.past.slice(1)
    }
  }
  return { ...history, gameWorkspace: next }
}

/** Undo or redo project Game data without changing any 2D document snapshots. */
export function stepGameHistory(history: HistoryState, direction: 'undo' | 'redo'): HistoryState {
  const current = history.gameWorkspace
  if (!current) return history
  const next = direction === 'undo' ? undoHistory(current) : redoHistory(current)
  return next === current ? history : { ...history, gameWorkspace: next }
}

/** Remember only an available level. Selection never changes the undo stacks. */
export function selectGameLevel(history: HistoryState, id: string): HistoryState {
  const game = history.gameWorkspace
  if (!game?.present?.levels.some(level => level.id === id) || game.activeLevelId === id) return history
  return { ...history, gameWorkspace: { ...game, activeLevelId: id } }
}

/** Validate every retained source and reject a corrupt Game envelope atomically. */
export function decodeGameWorkspace(input: unknown): GameWorkspace {
  measureJson(input, { maxBytes: GAME_HISTORY_BUDGET, maxChars: GAME_HISTORY_BUDGET })
  const game = input as GameWorkspace
  if (!game || !Array.isArray(game.past) || !Array.isArray(game.future) || game.past.length + game.future.length > 50
    || (game.activeLevelId !== undefined && (typeof game.activeLevelId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(game.activeLevelId)))) {
    throw new Error('Invalid Game workspace history.')
  }
  for (const source of [game.present, ...game.past, ...game.future]) if (source !== null) assertGameProject(source)
  return game
}
