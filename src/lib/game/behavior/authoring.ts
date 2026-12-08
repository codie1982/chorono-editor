import { withGameLibraryFolder } from '../libraryFolders'
import type { GameProjectSourceV1 } from '../types'
import type { GameBehaviorGraph } from './types'

/** Provide the same empty editable v1 source for Library and Actor creation. */
export function createGameBehaviorGraph(id: string, name: string): GameBehaviorGraph {
  return { id, name, version: 1, entries: {}, nodes: [] }
}

export const GAME_CODE_SOURCE_LIMIT = 24000

/** Seed a text source and its equivalent executable graph without loading TypeScript. */
export function createGameCodeComponent(id: string, name: string): GameBehaviorGraph {
  const text = 'function onInteract() {\n  game.showHint("Ready");\n}\n'
  return { id, name, version: 2, code: { version: 1, text }, entries: { interact: 'interact-1' },
    nodes: [{ id: 'interact-1', type: 'hint', text: 'Ready' }], dataNodes: [], dataLinks: [] }
}

/** Publish a new source and its optional folder together in the caller's command.
 * Actor bindings belong to the containing command and can be absent. */
export function appendGameBehaviorGraph(source: GameProjectSourceV1, graph: GameBehaviorGraph, folder?: string): GameProjectSourceV1 {
  const graphs = source.behaviorGraphs ?? []
  if (graphs.some(item => item.id === graph.id)) throw new Error('Behavior graph identities must be unique.')
  return withGameLibraryFolder({ ...source, behaviorGraphs: [...graphs, graph] }, 'behavior', graph.id, folder)
}
