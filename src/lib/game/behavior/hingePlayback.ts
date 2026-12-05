import type { GameAssemblyHingeAngles } from '../assembly/gameAssemblyMotion'

/** Committed angle and deterministic transition for one Actor's authored hinge. */
export interface GameHingePlayback {
  readonly nodeId: string
  readonly tick: number
  readonly duration: number
  readonly start: number
  readonly target: number
  readonly angle: number
  readonly opening: boolean
  readonly settled: boolean
  readonly revision: number
}

/** Start or reverse a sweep from its current absolute angle. All angles are in
 * parent-space degrees. Zero duration settles immediately on the invoking tick. */
export function startGameHinge(state: GameHingePlayback | undefined, geometry: GameAssemblyHingeAngles,
  mode: 'openOnce' | 'toggle', duration: number, nodeId: string, tick: number): GameHingePlayback {
  if (state && mode === 'openOnce') return state
  const opening = !(state?.opening ?? false)
  const start = state?.angle ?? geometry.initialAngle
  const target = opening ? geometry.openAngle : 0
  const settled = duration === 0 || start === target
  return { nodeId, tick, duration, start, target, opening, settled, angle: settled ? target : start,
    revision: (state?.revision ?? 0) + 1 }
}

/** Evaluate the exact fixed-step angle. Settled states keep identity so their
 * completion is emitted only when the first endpoint is reached. */
export function advanceGameHinge(state: GameHingePlayback, tick: number): GameHingePlayback {
  if (state.settled || tick <= state.tick) return state
  const u = Math.min(1, (tick - state.tick) / state.duration)
  return { ...state, settled: u === 1, angle: state.start + (state.target - state.start) * u * u * (3 - 2 * u) }
}
