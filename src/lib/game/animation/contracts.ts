import type { RigGoalOverrides } from '../../rig2d/frame'
import type { OverrideMap } from '../../evaluator'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { ParamValueMap } from '../../runtime/paramResolver'
import type { StateMachineDefinition } from '../../types'

/** Resolved, pinned reference to the selected 2D machine. Actor admission
 * supplies a finite numeric Speed parameter. Standalone preview may omit its
 * Speed override and sample the source's authored parameter defaults. */
export interface GameAnimationControllerSource {
  readonly machine: StateMachineDefinition
  readonly speedParameterId?: string
  readonly groundedParameterId?: string
}

/** One authored transition committed on the current simulation tick. */
export interface GameAnimationTransition {
  readonly id: string
  readonly fromStateId: string
  readonly toStateId: string
}

/** A terminal clip boundary identified by its Actor-local playback activation. */
export interface GameAnimationClipFinished {
  readonly clipId: string
  readonly activation: number
}

/** Completed repeat boundaries in (previousLoop, loop] within one activation. */
export interface GameAnimationClipLooped extends GameAnimationClipFinished {
  readonly previousLoop: number
  readonly loop: number
}

/** One shared gait crossing per activation, independent of the dominant clip. */
export interface GameAnimationSpeedBlendLooped {
  readonly activation: number
  readonly previousLoop: number
  readonly loop: number
}

/** The actual clip sampled for a pose, including inactive axis points. */
export interface GameAnimationWeightedClip {
  readonly timelineId: string
  readonly speed: number
  readonly weight: number
  readonly timeMs: number
}

/** A pose shared by rendering and gameplay. Maps are borrowed immutable inputs
 * even where shared 2D APIs declare them as Map. Time is in milliseconds,
 * weight is the target's fraction, and speed is design units per second. */
export interface GameAnimationFrameSample {
  readonly tick: number
  readonly stateId: string
  readonly clipId: string
  readonly activation: number
  readonly clipTimeMs: number
  readonly speed: number
  readonly grounded?: boolean
  readonly timeMs: number
  readonly overrides: OverrideMap
  readonly paramValues: ParamValueMap
  readonly blend?: {
    readonly fromStateId: string
    readonly toStateId: string
    readonly elapsedMs: number
    readonly durationMs: number
    readonly weight: number
  }
  readonly speedBlend?: { readonly phase: number; readonly clips: readonly GameAnimationWeightedClip[] }
  readonly speedBlendLooped?: GameAnimationSpeedBlendLooped
  readonly transition?: GameAnimationTransition
  readonly clipFinished?: GameAnimationClipFinished
  readonly clipLooped?: GameAnimationClipLooped
}

/** The world and pose sample which committed an animation event. */
interface GameAnimationEventContext {
  readonly actorId: string
  readonly tick: number
  readonly stateId: string
  readonly speed: number
  readonly grounded?: boolean
  readonly clipTimeMs: number
}

/** Event Track identity from the pinned 2D source. The 2D payload stays with
 * its source and the Game route supplies the executable action. */
export interface GameTimelineMarkerEvent extends GameAnimationEventContext {
  readonly type: 'timelineEvent'
  readonly compositionId: string
  readonly timelineId: string
  readonly eventId: string
  readonly eventName: string
  readonly eventTimeMs: number
  readonly activation: number
}

/** Committed animation events with the world Actor identity and fixed clock. */
export type GameAnimationEvent = GameTimelineMarkerEvent | ((
  | ({ readonly type: 'transition' } & GameAnimationTransition)
  | ({ readonly type: 'clipFinished' } & GameAnimationClipFinished)
  | ({ readonly type: 'clipLooped' } & GameAnimationClipLooped)
  | ({ readonly type: 'speedBlendLooped' } & GameAnimationSpeedBlendLooped)
) & GameAnimationEventContext)

/** Publish the same committed event ordering in preview and world playback. */
export function appendGameAnimationEvents(events: GameAnimationEvent[], actorId: string, frame: GameAnimationFrameSample): void {
  if (!frame.transition && !frame.clipLooped && !frame.speedBlendLooped && !frame.clipFinished) return
  const at = { actorId, tick: frame.tick, stateId: frame.stateId, speed: frame.speed, clipTimeMs: frame.clipTimeMs,
    ...(frame.grounded !== undefined && { grounded: frame.grounded }) }
  if (frame.transition) events.push({ ...at, ...frame.transition, type: 'transition' })
  if (frame.clipLooped) events.push({ ...at, ...frame.clipLooped, type: 'clipLooped' })
  if (frame.speedBlendLooped) events.push({ ...at, ...frame.speedBlendLooped, type: 'speedBlendLooped' })
  if (frame.clipFinished) events.push({ ...at, ...frame.clipFinished, type: 'clipFinished' })
}

/** A controller instance belongs to one Actor or isolated editor preview.
 * Forward each simulation tick from zero exactly once and pass the committed
 * sample to both readers. Dispose it when its lease ends. */
export interface GameAnimationSampler {
  sample(tick: number, speed: number, grounded?: boolean, goals?: RigGoalOverrides): GameAnimationFrameSample
  /** Resolve a layer-space point into centered composition coordinates. */
  point(sample: GameAnimationFrameSample, layerId: string, offset: Readonly<Vec2>): Readonly<Vec2>
  /** Resolve the solved tip of an admitted chain into centered composition units.
   * Hosts without an IK-capable pose adapter omit this operation. */
  ikTip?(sample: GameAnimationFrameSample, chainId: string): Readonly<Vec2>
  dispose(): void
}
