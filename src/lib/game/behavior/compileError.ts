/** Attach a graph, authored node and optional pin to a validation diagnostic
 * so the editor can focus saved source without inspecting error text. */
export class GameBehaviorCompileError extends Error {
  constructor(readonly graphId: string, message: string, readonly nodeId?: string, readonly pinId?: string) {
    super(`${graphId}${nodeId === undefined ? '' : `/${nodeId}`}: ${message}`)
    this.name = 'GameBehaviorCompileError'
  }
}
