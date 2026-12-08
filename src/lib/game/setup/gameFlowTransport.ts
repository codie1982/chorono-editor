export const GAME_FLOW_TRANSPORT_LABELS = { pause: 'Pause', resume: 'Resume' } as const
export type GameFlowTransportAction = keyof typeof GAME_FLOW_TRANSPORT_LABELS

/** Apply one typed Game Flow request against the live transport state. A
 * stale or repeated request cannot apply a second transition. The calling
 * host supplies the session operations and owns input and focus handoff. */
export function dispatchGameFlowTransport(action: GameFlowTransportAction, state: 'ready' | 'playing' | 'paused' | 'disposed',
  port: Record<GameFlowTransportAction, () => void>): boolean {
  if (state !== (action === 'pause' ? 'playing' : 'paused')) return false
  port[action]()
  return true
}
