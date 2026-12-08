import { createTrackSampler, type OverrideMap } from '../../evaluator'
import { isColorValue, isVec2 } from '../../animation/typedValues'
import type { LayerLookup } from '../../scene/LayerIndex'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'
import { computeLocalTime, computeTimelineCycleEnd, hasInfinitePlayback } from '../../timeline/playbackTime'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import type { AnimatableValue, ChronoSMState, Timeline } from '../../types'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameAnimationClipFinished, GameAnimationClipLooped } from './contracts'

export interface PreparedGameAnimationClip {
  readonly timeline: Timeline
  readonly repeatPeriodMs: number
  readonly endMs: number
  sample(localTimeMs: number, into?: OverrideMap): OverrideMap
}

/** One activation clock. Re-entering a state or sharing its clip across states
 * starts a distinct clock and completion identity. */
export interface GameAnimationActivation {
  readonly state: ChronoSMState
  readonly clip: PreparedGameAnimationClip
  readonly startTick: number
  readonly id: number
}

/** Prepare the existing typed track samplers once per pinned source. The
 * shared timeline owner interprets looping, finite repeats and ping-pong. */
export function prepareGameAnimationClip(timeline: Timeline): PreparedGameAnimationClip {
  const tracks = timeline.tracks.map(track => ({ target: track.target, sample: createTrackSampler(track) }))
  return {
    timeline,
    repeatPeriodMs: timeline.pingPong ? timeline.durationMs * 2 : timeline.durationMs,
    endMs: hasInfinitePlayback([timeline]) ? Number.POSITIVE_INFINITY : computeTimelineCycleEnd(timeline),
    sample(localTimeMs, into = new Map()) {
      for (const track of tracks) {
        const value = track.sample(localTimeMs)
        if (value !== null) into.set(track.target, value)
      }
      return into
    },
  }
}

/** Convert the Actor's exact integer tick offset to state-local milliseconds.
 * Deriving elapsed time from the activation tick avoids accumulating drift. */
function elapsedClipMs(activation: GameAnimationActivation, tick: number): number {
  return Math.max(0, tick - activation.startTick) * 1000 / GAME_STEP_HZ * (activation.state.speed ?? 1)
}

/** Resolve the repeating/clamped playhead at an exact fixed tick. */
export function gameAnimationClipTime(activation: GameAnimationActivation, tick: number): number {
  return computeLocalTime(activation.clip.timeline, elapsedClipMs(activation, tick))
}

/** Publish terminal and repeat crossings for the active clip only. During
 * a cross-fade, the outgoing activation is a visual contribution. A bounded
 * clip's last cycle is its finish, and preceding ones are repeat boundaries. */
export function gameAnimationClipEvents(activation: GameAnimationActivation, tick: number): {
  clipFinished?: GameAnimationClipFinished
  clipLooped?: GameAnimationClipLooped
} {
  if (tick <= activation.startTick) return {}
  const { timeline, endMs, repeatPeriodMs } = activation.clip
  const before = elapsedClipMs(activation, tick - 1)
  const now = elapsedClipMs(activation, tick)
  const maxLoop = Number.isFinite(endMs) ? Math.max(0, (timeline.loopCount ?? 1) - 1) : Number.POSITIVE_INFINITY
  const previousLoop = Math.min(maxLoop, Math.floor(before / repeatPeriodMs))
  const loop = Math.min(maxLoop, Math.floor(now / repeatPeriodMs))
  const identity = { clipId: timeline.id, activation: activation.id }
  return {
    ...(previousLoop < loop && { clipLooped: { ...identity, previousLoop, loop } }),
    ...(before < endMs && endMs <= now && { clipFinished: identity }),
  }
}

/** Read the authored rest value for one already validated animation address.
 * Missing optional payloads stay absent instead of becoming guessed zeroes. */
export function gameAnimationRestValue(target: string, layers: LayerLookup): AnimatableValue | undefined {
  const path = parseTrackTarget(target)
  if (!path || path.entityType !== 'layer') return undefined
  const layer = layers.get(path.entityId)
  if (!layer) return undefined
  const value = readPropertyPath(layer, path.propertyPath)
  return (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'string'
    || typeof value === 'boolean' || isVec2(value) || isColorValue(value) ? value : undefined
}
