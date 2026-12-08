import { measureJson } from '../../format/json'
import { withoutLegacyGameEditorStartup } from '../../game/setup/gameSettings'
import type { GameProjectSourceV1 } from '../../game/types'
import { assertGameProject } from '../../game/validation'
import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../commands-keyframe'
import { pushHistory, redoHistory, undoHistory, type HistoryState, type SnapshotHistory } from '../history'
import { applyGameAnimationSceneEdit, captureGameAnimationSceneEdit, gameAnimationSceneHistory,
  validGameAnimationSceneEdit, type GameAnimationSceneEdit } from './GameAnimationHistory'

type Source = GameProjectSourceV1 | null
/** Local startup preferences are saved with the workspace outside source snapshots. */
export type GameWorkspace = SnapshotHistory<Source> & {
  activeGameId?: string
  activeLevelId?: string
  editorStartupLevels?: Readonly<Record<string, string>>
  animationPast?: readonly (GameAnimationSceneEdit | null)[]
  animationFuture?: readonly (GameAnimationSceneEdit | null)[]
}

/** An omitted level clears the preference and lets the runtime entry supply the fallback. */
export interface GameEditorStartupEdit {
  readonly gameId: string
  readonly levelId?: string
}

const GAME_HISTORY_BUDGET = 8 * 1024 ** 2
const EMPTY_WORKSPACE: GameWorkspace = { present: null, past: [], future: [] }

/** Read one game ID from serialized preference data without consulting the object's prototype. */
export function gameEditorStartupPreference(levels: GameWorkspace['editorStartupLevels'], gameId: string): string | undefined {
  return levels && Object.prototype.hasOwnProperty.call(levels, gameId) ? levels[gameId] : undefined
}

/** Validate a candidate against the same source that the settings command will publish. */
function editEditorStartup(workspace: GameWorkspace, edit: GameEditorStartupEdit): GameWorkspace {
  const game = workspace.present?.games.find(item => item.id === edit.gameId)
  if (!game) throw new Error('The game was removed.')
  const levelId = edit.levelId
  if (levelId !== undefined && (!game.levelIds.includes(levelId) || !workspace.present?.levels.some(level => level.id === levelId))) {
    throw new Error('Choose an editor startup level in this game.')
  }
  if (gameEditorStartupPreference(workspace.editorStartupLevels, edit.gameId) === levelId) return workspace
  const editorStartupLevels = levelId === undefined ? { ...workspace.editorStartupLevels }
    : { ...workspace.editorStartupLevels, [edit.gameId]: levelId }
  if (levelId === undefined) delete editorStartupLevels[edit.gameId]
  return { ...workspace, editorStartupLevels }
}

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

/** Validate source and preferences together, then commit as one workspace update.
 * Only source changes enter Undo and invalidate Redo. Trim the farthest undo
 * states so the complete workspace remains portable under its size cap. */
export function dispatchGameCommand(history: HistoryState, command: EditorCommand<Source>,
  startup?: GameEditorStartupEdit): HistoryState {
  const workspace = history.gameWorkspace ?? EMPTY_WORKSPACE
  const present = command.execute(workspace.present)
  const updated = present === workspace.present ? workspace : pushGameStep(workspace, present)
  const next = startup ? editEditorStartup(updated, startup) : updated
  if (next === workspace) return history
  return { ...history, gameWorkspace: fitGameWorkspace(next) }
}

/** Evaluate the pure 2D source edit against the existing composition first.
 * An optional Game binding command reads its result and publishes both owners
 * in one project history step. Errors leave the caller's history untouched. */
export function dispatchGameAnimationCommand(history: HistoryState, compositionId: string,
  updateScene: (scene: ChronoScene) => ChronoScene, command?: EditorCommand<Source>): HistoryState {
  const workspace = history.gameWorkspace ?? EMPTY_WORKSPACE
  const scene = gameAnimationSceneHistory(history, compositionId).present
  const candidate = updateScene(scene)
  const edit = candidate === scene ? undefined : captureGameAnimationSceneEdit(compositionId, scene, candidate)
  const present = command ? command.execute(workspace.present) : workspace.present
  if (!edit && present === workspace.present) return history
  const next = fitGameWorkspace(pushGameStep(workspace, present, edit))
  if (edit && !next.animationPast?.length) throw new RangeError('The Animation Controller edit exceeds the project Undo budget.')
  return { ...(edit ? applyGameAnimationSceneEdit(history, edit, 'redo') : history), gameWorkspace: next }
}

type AnimationSteps = readonly (GameAnimationSceneEdit | null)[]

/** Strip empty companion stacks so ordinary projects retain their old shape. */
function withAnimationSteps(workspace: GameWorkspace, past?: AnimationSteps, future?: AnimationSteps): GameWorkspace {
  const { animationPast: _past, animationFuture: _future, ...rest } = workspace
  return { ...rest, ...(past?.some(Boolean) ? { animationPast: past } : {}), ...(future?.some(Boolean) ? { animationFuture: future } : {}) }
}

/** Align companions with the ordinary retention and redo rules. */
function pushGameStep(workspace: GameWorkspace, present: Source, edit?: GameAnimationSceneEdit): GameWorkspace {
  const next = pushHistory(workspace, present)
  if (!edit && !workspace.animationPast && !workspace.animationFuture) return next
  const past = workspace.animationPast ?? workspace.past.map(() => null)
  return withAnimationSteps(next, [...past, edit ?? null].slice(-next.past.length))
}

/** Drop the farthest Game Undo source and corresponding companion together. */
function fitGameWorkspace(workspace: GameWorkspace): GameWorkspace {
  let next = workspace
  while (true) {
    try { measureJson(next, { maxBytes: GAME_HISTORY_BUDGET, maxChars: GAME_HISTORY_BUDGET }); return next }
    catch (error) {
      if (!(error instanceof RangeError) || !next.past.length) throw error
      next = withAnimationSteps({ ...next, past: next.past.slice(1) }, next.animationPast?.slice(1), next.animationFuture)
    }
  }
}

/** Move one Game step. A companion source edit applies to the 2D owner before
 * the new Game source is published. Other Game steps keep 2D history intact. */
export function stepGameHistory(history: HistoryState, direction: 'undo' | 'redo'): HistoryState {
  const current = history.gameWorkspace
  if (!current) return history
  const next = direction === 'undo' ? undoHistory(current) : redoHistory(current)
  if (next === current) return history
  if (!current.animationPast && !current.animationFuture) return { ...history, gameWorkspace: next }
  const past = current.animationPast ?? current.past.map(() => null)
  const future = current.animationFuture ?? current.future.map(() => null)
  const undo = direction === 'undo'
  const edit = (undo ? past[past.length - 1] : future[0]) ?? null
  const scene = edit ? applyGameAnimationSceneEdit(history, edit, direction) : history
  const gameWorkspace = undo ? withAnimationSteps(next, past.slice(0, -1), [edit, ...future])
    : withAnimationSteps(next, [...past, edit], future.slice(1))
  return { ...scene, gameWorkspace }
}

/** Remember an available level and, when supplied, its explicit Game owner.
 * A shared level retains the selected Game. Unqualified legacy selection
 * falls back to the level's owner. Selection never changes the undo stacks. */
export function selectGameLevel(history: HistoryState, id: string, gameId?: string): HistoryState {
  const workspace = history.gameWorkspace
  if (!workspace?.present?.levels.some(level => level.id === id)) return history
  const owner = workspace.present.games.find(game => game.id === (gameId ?? workspace.activeGameId))
  if (gameId !== undefined && !owner?.levelIds.includes(id)) return history
  const activeGameId = owner?.levelIds.includes(id) ? owner.id : undefined
  if (workspace.activeLevelId === id && workspace.activeGameId === activeGameId) return history
  const { activeGameId: _oldGame, ...rest } = workspace
  return { ...history, gameWorkspace: { ...rest, activeLevelId: id, ...(activeGameId && { activeGameId }) } }
}

/** Validate the serialization form of a Game or Level ID. Broken links are repairable. */
function isWorkspaceId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
}

/** Move the newest applicable legacy preference for each game out of source.
 * Present wins for existing games. For absent games, search Undo from newest,
 * then Redo in execution order. All archived sources are cleaned. */
function migrateEditorStartup(workspace: GameWorkspace): GameWorkspace {
  const preferences = new Map(Object.entries(workspace.editorStartupLevels ?? {}))
  const visited = new Set<string>()
  let changed = false
  const clean = (source: Source): Source => {
    if (!source) return source
    const games = source.games.map(game => {
      const legacyLevelId = game.settings?.editorStartupLevelId
      if (!visited.has(game.id) && !preferences.has(game.id) && legacyLevelId !== undefined) preferences.set(game.id, legacyLevelId)
      visited.add(game.id)
      return withoutLegacyGameEditorStartup(game)
    })
    if (games.every((game, index) => game === source.games[index])) return source
    changed = true
    return { ...source, games }
  }
  const present = clean(workspace.present)
  const past = [...workspace.past].reverse().map(clean).reverse()
  const future = workspace.future.map(clean)
  return changed ? { ...workspace, present, past, future, editorStartupLevels: Object.fromEntries(preferences) } : workspace
}

/** Keep serialized companion positions aligned to ordinary Game history. */
function validAnimationSteps(steps: AnimationSteps | undefined, length: number): boolean {
  return steps === undefined || (Array.isArray(steps) && steps.length === length
    && steps.every(edit => edit === null || validGameAnimationSceneEdit(edit)))
}

/** Validate every retained source and migrate legacy editor-only data before the
 * workspace reaches the open project. Reject a corrupt envelope atomically. */
export function decodeGameWorkspace(input: unknown): GameWorkspace {
  measureJson(input, { maxBytes: GAME_HISTORY_BUDGET, maxChars: GAME_HISTORY_BUDGET })
  const game = input as GameWorkspace
  if (!game || !Array.isArray(game.past) || !Array.isArray(game.future) || game.past.length + game.future.length > 50
    || !validAnimationSteps(game.animationPast, game.past.length) || !validAnimationSteps(game.animationFuture, game.future.length)
    || (game.activeGameId !== undefined && !isWorkspaceId(game.activeGameId))
    || (game.activeLevelId !== undefined && !isWorkspaceId(game.activeLevelId))
    || (game.editorStartupLevels !== undefined && (!game.editorStartupLevels
      || typeof game.editorStartupLevels !== 'object' || Array.isArray(game.editorStartupLevels)
      || Object.entries(game.editorStartupLevels).some(([id, levelId]) => !isWorkspaceId(id) || !isWorkspaceId(levelId))))) {
    throw new Error('Invalid Game workspace history.')
  }
  for (const source of [game.present, ...game.past, ...game.future]) if (source !== null) assertGameProject(source)
  return migrateEditorStartup(game)
}
