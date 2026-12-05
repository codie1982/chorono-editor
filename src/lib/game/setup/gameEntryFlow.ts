import type { GameDefinition } from '../types'

/**
 * Authored G1 entry route. The flow identity belongs to its Game and each
 * node ID is scoped to that flow. Later node types require a supported
 * version before either editor Play Game or the standalone player can run.
 */
export interface GameEntryFlowV1 {
  readonly version: 1
  readonly id: string
  readonly start: Readonly<{ id: string; type: 'start'; nextNodeId: string }>
  readonly loadLevel: Readonly<{ id: string; type: 'loadLevel'; levelId: string }>
}

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)

/** Create the same stable, linked G1 flow for a new Game or an explicit legacy upgrade. */
export function createGameEntryFlow(gameId: string, levelId: string): GameEntryFlowV1 {
  const loadLevel = { id: 'load-level', type: 'loadLevel', levelId } as const
  return { version: 1, id: gameId, start: { id: 'start', type: 'start', nextNodeId: loadLevel.id }, loadLevel }
}

/** Read the authored destination, falling back to the v1 level field on legacy Games. */
export function gameEntryLevelId(game: GameDefinition): string {
  return game.entryFlow?.loadLevel.levelId ?? game.entryLevelId
}

/** Keep the flow and node identities when changing its target or repairing its Start link. */
export function retargetGameEntryFlow(flow: GameEntryFlowV1, levelId: string): GameEntryFlowV1 {
  if (flow.loadLevel.levelId === levelId && flow.start.nextNodeId === flow.loadLevel.id) return flow
  return { ...flow, start: { ...flow.start, nextNodeId: flow.loadLevel.id }, loadLevel: { ...flow.loadLevel, levelId } }
}

/** Validate the serialized types and identities. Unresolved links are kept for editor repair. */
export function assertGameEntryFlow(input: unknown, gameId: string): asserts input is GameEntryFlowV1 {
  const flow = input as GameEntryFlowV1 | undefined
  if (!flow || flow.version !== 1) throw new Error(`Unsupported EntryFlow version in Game ${gameId}.`)
  if (!validId(flow.id) || flow.start?.type !== 'start' || flow.loadLevel?.type !== 'loadLevel'
    || !validId(flow.start.id) || !validId(flow.loadLevel.id) || flow.start.id === flow.loadLevel.id
    || !validId(flow.start.nextNodeId) || !validId(flow.loadLevel.levelId)) {
    throw new Error(`Invalid EntryFlow nodes in Game ${gameId}.`)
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
