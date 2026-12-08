import type { GameBehaviorEvent, GameLevelRequest } from '../behavior'
import type { GameEvent } from './contacts'
import { isGameInputCode } from './GameInput'
import { assertGameActionRecording, type GameActionRecordingV1 } from './gameActionTick'
import type { GameSession } from './GameSession'

export interface GameReplayEdge {
  /** One-based global replay tick, independent of the current level's local tick. */
  readonly tick: number
  readonly code: string
  readonly type: 'press' | 'release'
}

export interface GameReplayTrace {
  readonly tick: number
  readonly events: readonly GameEvent[]
  readonly behaviorEvents: readonly GameBehaviorEvent[]
  readonly transition?: GameLevelRequest
}

/** Replay an ordered keyboard recording or device-independent tick samples
 * without running a wall clock or dropping ticks. A level request
 * requires a handoff callback that supplies a freshly prepared paused session
 * synchronously. Only then does replay stop the previous world. The returned
 * session remains caller-owned. Authored Flow requests are kept in the event
 * trace. The offline replay acknowledges them without stopping the tick stream.
 * An absent or failed handoff throws and leaves
 * the still-active previous world intact.
 */
export function replayGameTicks(
  initial: GameSession, ticks: number, recording: readonly GameReplayEdge[] | GameActionRecordingV1,
  prepareLevel?: (request: GameLevelRequest, active: GameSession) => GameSession,
): { readonly session: GameSession; readonly trace: readonly GameReplayTrace[] } {
  if (!Number.isSafeInteger(ticks) || ticks < 0 || ticks > 36000) throw new RangeError('Game replay tick budget exceeded.')
  if (!initial.isPaused || initial.frame.tick !== 0) throw new Error('Game replay requires a fresh paused session.')
  const edges: readonly GameReplayEdge[] = Array.isArray(recording) ? recording : []
  const samples = Array.isArray(recording) ? undefined : actionSamples(recording, ticks)
  if (edges.length > 65536) throw new RangeError('Game replay input budget exceeded.')
  let previousTick = 0
  for (const edge of edges) {
    if (edge.tick < 1 || edge.tick > ticks || !Number.isSafeInteger(edge.tick) || edge.tick < previousTick
      || !isGameInputCode(edge.code, initial.input.map) || edge.type !== 'press' && edge.type !== 'release') {
      throw new Error('Invalid tick or action in Game replay.')
    }
    previousTick = edge.tick
  }
  const trace: GameReplayTrace[] = []
  let active = initial
  active.input.clear()
  let edgeIndex = 0
  for (let tick = 1; tick <= ticks; tick++) {
    while (edges[edgeIndex]?.tick === tick) {
      const edge = edges[edgeIndex++]
      if (edge.type === 'press') active.input.press(edge.code)
      else active.input.release(edge.code)
    }
    active.input.takePause(active.frame.tick)
    const frame = active.step(samples?.[tick - 1])
    active.takeFlowRequest()
    const transition = frame.levelRequest
    if (frame.events.length || frame.behaviorEvents.length) {
      trace.push({ tick, events: frame.events, behaviorEvents: frame.behaviorEvents, transition })
    }
    if (transition) {
      if (!prepareLevel) throw new Error('A Game replay level request needs a handoff callback.')
      const next = prepareLevel(transition, active)
      if (next === active || !next.isPaused || next.frame.tick !== 0) throw new Error('Game replay handoff requires a fresh paused session.')
      next.input.clear()
      active.stop()
      active = next
    }
  }
  return { session: active, trace }
}

/** Decode and detach the normalized samples before stepping. A caller changing
 * its original recording during a world handoff cannot alter remaining ticks. */
function actionSamples(recording: unknown, ticks: number): GameActionRecordingV1['ticks'] {
  assertGameActionRecording(recording, ticks)
  return recording.ticks.map(frame => ({ tick: frame.tick, clearGeneration: frame.clearGeneration, sample: { ...frame.sample },
    ...(frame.hudCommands?.length && { hudCommands: [...frame.hudCommands] }) }))
}
