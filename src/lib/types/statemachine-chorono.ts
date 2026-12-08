// ── State Machine — Chrono 2D editor types (BL-09) ───────────────────────────
// Chrono-specific extension of the platform-agnostic FSM core. Here a state is
// backed by a `Timeline` from `ChronoScene.timelines[]`: when the state is
// active, that timeline plays. A Game state can also define a Speed Blend.

import type { BaseSMState, BaseSMTransition } from './statemachine-base'

/** Ordered points on an Actor speed axis in design units per second. */
export interface ChronoSpeedBlend {
  readonly version: 1
  readonly samples: readonly { readonly speed: number; readonly timelineId: string }[]
}

/**
 * A Chrono state plays one timeline while active.
 * `timelineId` references `ChronoScene.timelines[].id`.
 */
export interface ChronoSMState extends BaseSMState {
  /** Which timeline plays while this state is active. */
  timelineId: string
  /** Playback rate multiplier for this state's timeline. Default 1. */
  speed?: number
  /** Optional Game pose source. The single timeline remains the 2D editor fallback. */
  speedBlend?: ChronoSpeedBlend
}

/**
 * A complete state machine attached to a scene. Drives which timeline is the
 * active playhead and how transitions blend between them.
 */
export interface StateMachineDefinition {
  id: string
  name: string
  /** State that is active when the machine starts. */
  initialStateId: string
  states: ChronoSMState[]
  transitions: BaseSMTransition[]
}

/** References include the 2D fallback and each authored speed point. A
 * malformed point is diagnosed when its Game source is admitted. */
export function chronoStateTimelineIds(state: ChronoSMState): string[] {
  return [state.timelineId, ...(Array.isArray(state.speedBlend?.samples)
    ? state.speedBlend.samples.flatMap(sample => typeof sample?.timelineId === 'string' ? [sample.timelineId] : []) : [])]
}
