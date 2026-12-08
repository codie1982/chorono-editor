import { isGameSourceId } from '../sourceValidation'
import type { GameDefinition, Level } from '../types'

/**
 * Authored G1 entry route. The flow identity belongs to its Game and each
 * node ID is scoped to that flow. Later node types require a supported
 * version before either editor Play Game or the standalone player can run.
 */
export interface GameEntryFlowV1 {
  readonly version: 1
  readonly id: string
  readonly start: Readonly<{ id: string; type: 'start'; nextNodeId: string }>
  readonly loadLevel: Readonly<{ id: string; type: 'loadLevel'; levelId: string; spawnId?: string }>
}

/** Create the same stable, linked G1 flow for a new Game or an explicit legacy upgrade. */
export function createGameEntryFlow(gameId: string, levelId: string): GameEntryFlowV1 {
  const loadLevel = { id: 'load-level', type: 'loadLevel', levelId } as const
  return { version: 1, id: gameId, start: { id: 'start', type: 'start', nextNodeId: loadLevel.id }, loadLevel }
}

/** Read the authored destination, falling back to the v1 level field on legacy Games. */
export function gameEntryLevelId(game: GameDefinition): string {
  return game.entryFlow?.loadLevel.levelId ?? game.entryLevelId
}

/** Keep node identities while repairing Start or selecting a different level.
 * A level change clears the old level's independently scoped spawn. */
export function retargetGameEntryFlow(flow: GameEntryFlowV1, levelId: string): GameEntryFlowV1 {
  if (flow.loadLevel.levelId === levelId && flow.start.nextNodeId === flow.loadLevel.id) return flow
  const loadLevel = { ...flow.loadLevel, levelId }
  if (flow.loadLevel.levelId !== levelId) delete loadLevel.spawnId
  return { ...flow, start: { ...flow.start, nextNodeId: flow.loadLevel.id }, loadLevel }
}

/** Choose a spawn in the target level or restore the existing automatic policy.
 * The caller checks membership once it has a level source. */
export function setGameEntryFlowSpawn(flow: GameEntryFlowV1, spawnId?: string): GameEntryFlowV1 {
  if (flow.loadLevel.spawnId === spawnId) return flow
  const loadLevel = { ...flow.loadLevel }
  if (spawnId === undefined) delete loadLevel.spawnId
  else loadLevel.spawnId = spawnId
  return { ...flow, loadLevel }
}

/** Validate the serialized types and identities. Unresolved links are kept for editor repair. */
export function assertGameEntryFlow(input: unknown, gameId: string): asserts input is GameEntryFlowV1 {
  const flow = input as GameEntryFlowV1 | undefined
  if (!flow || flow.version !== 1) throw new Error(`Unsupported EntryFlow version in Game ${gameId}.`)
  if (!isGameSourceId(flow.id) || flow.start?.type !== 'start' || flow.loadLevel?.type !== 'loadLevel'
    || !isGameSourceId(flow.start.id) || !isGameSourceId(flow.loadLevel.id) || flow.start.id === flow.loadLevel.id
    || !isGameSourceId(flow.start.nextNodeId) || !isGameSourceId(flow.loadLevel.levelId)
    || (flow.loadLevel.spawnId !== undefined && !isGameSourceId(flow.loadLevel.spawnId))) {
    throw new Error(`Invalid EntryFlow nodes in Game ${gameId}.`)
  }
}

/** Report a broken explicit spawn at the Load Level node before admission. */
export function gameEntrySpawnIssue(flow: GameEntryFlowV1 | undefined, level: Level): string | undefined {
  if (!flow) return
  const { id, spawnId } = flow.loadLevel
  if (spawnId !== undefined && !level.spawns.some(spawn => spawn.id === spawnId)) {
    return `EntryFlow ${flow.id} · Load Level (${id}): Missing spawn ${spawnId} in ${level.name}.`
  }
}

/** Resolve a validated Start connection before Play or build prepares the target level. */
export function gameEntryFlowTarget(flow: GameEntryFlowV1): string {
  const issue = gameEntryFlowConnectionIssue(flow)
  if (issue) throw new Error(issue)
  return flow.loadLevel.levelId
}

/** Supply one repair message for an unlinked Start node to the editor and runtime. */
export function gameEntryFlowConnectionIssue(flow: GameEntryFlowV1): string | undefined {
  if (flow.start.nextNodeId !== flow.loadLevel.id) {
    return `EntryFlow ${flow.id} · Start (${flow.start.id}): connect to Load Level (${flow.loadLevel.id}).`
  }
}
