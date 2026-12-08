import { GAME_INPUT_INTERACTION_LIMIT, type GameInputSample } from './GameInput'
import { isMotionGamePortAddress } from '../../animation/gameInterface'

export const GAME_HUD_COMMAND_LIMIT = 32

/** The gameplay values consumed on one completed 60 Hz tick. The tick and
 * clear counter are local to a world. The counter invalidates held/buffered
 * movement across capture boundaries even when no simulation tick elapsed. */
export interface GameActionTick {
  readonly tick: number
  readonly clearGeneration: number
  readonly sample: GameInputSample
  readonly hudCommands?: readonly string[]
}

/** Portable gameplay input for contiguous ticks in execution order. The local
 * tick returns to one after each admitted level change. Device observations and
 * the host Pause command belong to the separate live input trace. */
export interface GameActionRecordingV1 {
  readonly version: 1
  readonly ticks: readonly GameActionTick[]
}

/** Check an injected input snapshot before it reaches physics or behavior.
 * A planar unit vector may have sub-picounit floating-point normalization error. */
export function assertGameActionTick(frame: unknown): asserts frame is GameActionTick {
  const value = frame as Partial<GameActionTick> | undefined
  const sample = value?.sample
  if (!value || typeof value.tick !== 'number' || !Number.isSafeInteger(value.tick) || value.tick < 1
    || typeof value.clearGeneration !== 'number' || !Number.isSafeInteger(value.clearGeneration) || value.clearGeneration < 0
    || !sample || !Number.isFinite(sample.x) || !Number.isFinite(sample.y) || Math.hypot(sample.x, sample.y) > 1 + 1e-12
    || !Number.isSafeInteger(sample.interactions) || sample.interactions < 0 || sample.interactions > GAME_INPUT_INTERACTION_LIMIT
    || (sample.jump !== undefined && typeof sample.jump !== 'boolean')
    || (value.hudCommands !== undefined && (!Array.isArray(value.hudCommands)
      || value.hudCommands.length > GAME_HUD_COMMAND_LIMIT || !value.hudCommands.every(isMotionGamePortAddress)))) {
    throw new Error('Invalid Game action tick.')
  }
}

/** Check the version, bounded tick count and every value before replay changes
 * live state. Local ordering is checked as worlds are admitted. */
export function assertGameActionRecording(value: unknown, ticks: number): asserts value is GameActionRecordingV1 {
  const recording = value as Partial<GameActionRecordingV1> | undefined
  if (recording?.version !== 1 || !Array.isArray(recording.ticks) || recording.ticks.length !== ticks) {
    throw new Error('Invalid Game action recording version or tick count.')
  }
  let priorTick = 0, priorGeneration = 0
  for (const frame of recording.ticks) {
    assertGameActionTick(frame)
    if (frame.tick !== 1 && (frame.tick !== priorTick + 1 || frame.clearGeneration < priorGeneration)) {
      throw new Error('Invalid order in Game action recording.')
    }
    priorTick = frame.tick
    priorGeneration = frame.clearGeneration
  }
}
