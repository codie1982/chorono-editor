import type { RigGoalOverrides } from '../../rig2d/frame'
import { resolveGameIKChain } from '../ik/ikBinding'
import type { GameIKChainRef } from '../ik/types'
import { createGameTimelineAnimator } from '../render/GameHandPoseSampler'
import { computeLocalTime, getLayerValue, mergeOverrides, type OverrideMap } from '../../evaluator'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { createEvaluatedWorldMatrixResolver } from '../../geometry/evaluatedWorldMatrix'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { buildParamValues, type ParamValueMap } from '../../runtime/paramResolver'
import { LayerIndex } from '../../scene/LayerIndex'
import { blendOverrides } from '../../statemachine/blend'
import { StateMachineRuntime } from '../../statemachine/StateMachineRuntime'
import type { AnimatableValue, ChronoScene } from '../../types'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameAnimationControllerSource, GameAnimationFrameSample, GameAnimationSampler, GameAnimationTransition,
  GameAnimationWeightedClip } from './contracts'
import { chronoStateTimelineIds } from '../../types/statemachine-chorono'
import { GameSpeedBlendPlayer } from './gameSpeedBlend'
import {
  gameAnimationClipEvents, gameAnimationClipTime, gameAnimationRestValue, prepareGameAnimationClip,
  type GameAnimationActivation, type PreparedGameAnimationClip,
} from './GameActorAnimatorClips'

type PoseActivation = GameAnimationActivation & { speedBlend?: GameSpeedBlendPlayer }

interface StatePose {
  readonly overrides: OverrideMap
  readonly clips: readonly Pick<GameAnimationWeightedClip, 'timelineId' | 'timeMs' | 'weight'>[]
  readonly clipId: string
  readonly clipTimeMs: number
  readonly speedBlend?: GameAnimationFrameSample['speedBlend']
  readonly speedBlendLooped?: GameAnimationFrameSample['speedBlendLooped']
}

interface OutgoingPose {
  readonly activation: PoseActivation
  /** An interrupted cross-fade starts from its current authored contribution. */
  readonly interrupted?: StatePose
  readonly durationMs: number
}

/** Own one Actor's or preview's animation clocks and the established 2D state
 * runtime. The source is pinned for the lease. The sampler emits detached
 * snapshots and never changes the source, Actor transforms or collider state. */
class GameActorAnimator implements GameAnimationSampler {
  private readonly runtime: StateMachineRuntime
  private readonly layers: LayerIndex
  private readonly clips = new Map<string, PreparedGameAnimationClip>()
  private readonly background: readonly PreparedGameAnimationClip[]
  private readonly machineTimelineIds: ReadonlySet<string>
  private readonly rest = new Map<string, AnimatableValue>()
  private lastTick = -1
  private active: PoseActivation
  private outgoing?: OutgoingPose
  private pendingTransition?: GameAnimationTransition
  private cachedPointSample?: {
    readonly sample: GameAnimationFrameSample
    readonly resolve: ReturnType<typeof createEvaluatedWorldMatrixResolver>
  }
  private disposed = false

  constructor(private readonly scene: ChronoScene, private readonly source: GameAnimationControllerSource) {
    const { machine } = source
    this.layers = new LayerIndex(scene.layers)
    this.runtime = new StateMachineRuntime(machine, event => {
      if (event.type === 'transitionFired' && event.transitionId && event.from && event.to) {
        this.pendingTransition = { id: event.transitionId, fromStateId: event.from, toStateId: event.to }
      }
    })
    const selectedIds = new Set(machine.states.flatMap(chronoStateTimelineIds))
    this.machineTimelineIds = new Set([...Array.from(selectedIds),
      ...(scene.stateMachines ?? []).flatMap(owned => owned.states.flatMap(chronoStateTimelineIds))])
    for (const timeline of scene.timelines) {
      if (this.machineTimelineIds.has(timeline.id) && !selectedIds.has(timeline.id)) continue
      this.clips.set(timeline.id, prepareGameAnimationClip(timeline))
      if (selectedIds.has(timeline.id)) for (const track of timeline.tracks) {
        const value = gameAnimationRestValue(track.target, this.layers)
        if (value !== undefined) this.rest.set(track.target, value)
      }
    }
    this.background = Array.from(this.clips.values()).filter(clip => !this.machineTimelineIds.has(clip.timeline.id))
    this.active = this.startActivation(0, 1)
  }

  /** Commit one sample after physics. Tick zero presents the authored initial
   * state. A new activation starts at local time zero on its transition tick. */
  sample(tick: number, speed: number, grounded?: boolean, rigGoalOverrides?: RigGoalOverrides): GameAnimationFrameSample {
    if (this.disposed) throw new Error('The Actor animation sampler has been released.')
    if (!Number.isSafeInteger(tick) || tick !== this.lastTick + 1 || !Number.isFinite(speed) || speed < 0) {
      throw new RangeError('Animation samples require contiguous Game ticks and a finite nonnegative speed.')
    }
    const timeMs = tick * 1000 / GAME_STEP_HZ
    const { speedParameterId, groundedParameterId } = this.source
    const movement: ParamValueMap = new Map()
    if (speedParameterId !== undefined) movement.set(speedParameterId, speed)
    if (groundedParameterId !== undefined && grounded !== undefined) movement.set(groundedParameterId, grounded)
    const params = buildParamValues(this.scene.parameters ?? [], movement)
    const background: OverrideMap = new Map()
    for (const clip of this.background) clip.sample(computeLocalTime(clip.timeline, timeMs), background)
    const transition = this.advance(tick, timeMs, speed, params, background)
    const { active, outgoing } = this
    const { state } = active
    const incoming = this.sampleActivation(active, tick, speed, background)
    const { clipId, clipTimeMs, speedBlend, speedBlendLooped } = incoming
    const blendState = this.runtime.getBlend(timeMs)
    const weight = blendState?.alpha ?? 1
    const contribution = outgoing && blendState ? this.mix(outgoing, tick, speed, incoming, weight, background) : incoming
    const timelineTimes = new Map<string, number>()
    const timelineWeights = new Map<string, number>(Array.from(this.machineTimelineIds, id => [id, 0] as const))
    for (const clip of contribution.clips) {
      timelineTimes.set(clip.timelineId, clip.timeMs)
      timelineWeights.set(clip.timelineId, clip.weight)
    }
    const pose = evaluateSceneFrame(this.scene, timeMs, {
      baseOverrides: mergeOverrides(background, contribution.overrides), paramValues: params, timelineTimes, timelineWeights, rigGoalOverrides,
    })
    const blend = outgoing && blendState ? {
      fromStateId: outgoing.activation.state.id,
      toStateId: state.id,
      durationMs: outgoing.durationMs,
      elapsedMs: outgoing.durationMs * weight,
      weight,
    } : undefined
    this.lastTick = tick
    return Object.freeze({
      tick, timeMs, speed, stateId: state.id, clipId, activation: active.id, clipTimeMs,
      ...(grounded !== undefined && { grounded }),
      overrides: pose.overrides, paramValues: pose.paramValues,
      ...(blend && { blend: Object.freeze(blend) }),
      ...(transition && { transition }),
      ...(speedBlend ? { speedBlend, ...(speedBlendLooped && { speedBlendLooped }) } : gameAnimationClipEvents(active, tick)),
    })
  }

  /** Read precisely the rig-solved pose supplied to both render surfaces.
   * Cache common ancestor transforms only for the last queried sample. */
  point(sample: GameAnimationFrameSample, layerId: string, offset: Readonly<Vec2>): Readonly<Vec2> {
    if (this.disposed) throw new Error('The Actor animation sampler has been released.')
    const layer = this.layers.get(layerId)
    if (!layer) throw new Error('The linked Hand Point layer has no evaluated pose.')
    if (this.cachedPointSample?.sample !== sample) {
      this.cachedPointSample = { sample, resolve: createEvaluatedWorldMatrixResolver(this.scene, sample.timeMs, sample.overrides, this.layers) }
    }
    const projected = this.cachedPointSample.resolve(layer).applyToPoint(offset)
    return { x: projected.x - this.scene.composition.width / 2, y: projected.y - this.scene.composition.height / 2 }
  }

  /** Release transient pose caches. The caller releases the pinned source
   * reference together with the Actor's sampler lease. */
  dispose(): void {
    this.cachedPointSample = undefined
    this.outgoing = undefined
    this.disposed = true
  }

  /** Observe the shared machine's chosen transition and adjust its clip
   * clocks from the current tick. Keep the departing visual during a blend. */
  private advance(tick: number, timeMs: number, speed: number, params: ParamValueMap, background: OverrideMap): GameAnimationTransition | undefined {
    const previousBlend = this.runtime.peekBlend(timeMs)
    const before = this.active
    if (tick > 0) this.runtime.tickGuards(id => params.get(id), timeMs)
    const transition = this.pendingTransition
    this.pendingTransition = undefined
    if (transition) {
      const durationMs = this.source.machine.transitions.find(edge => edge.id === transition.id)?.blendMs ?? 0
      const interrupted = durationMs > 0 && previousBlend && this.outgoing
        ? this.mix(this.outgoing, tick, speed, this.sampleActivation(before, tick, speed, background), previousBlend.alpha, background)
        : undefined
      this.active = this.startActivation(tick, before.id + 1)
      this.outgoing = durationMs > 0 ? { activation: before, interrupted, durationMs } : undefined
    } else if (!previousBlend) this.outgoing = undefined
    return transition && Object.freeze(transition)
  }

  /** Bind the new clock to the validated timeline of the shared active state. */
  private startActivation(tick: number, id: number): PoseActivation {
    const state = this.runtime.currentState
    const clip = state && this.clips.get(state.timelineId)
    if (!state || !clip) throw new Error('The resolved Actor animation state has no linked 2D timeline.')
    const speedBlend = state.speedBlend && new GameSpeedBlendPlayer(state.speedBlend, id => {
      const sample = this.clips.get(id)
      if (!sample) throw new Error(`Speed Blend timeline "${id}" is unavailable.`)
      return sample
    }, tick, state.speed ?? 1)
    return { state, clip, startTick: tick, id, speedBlend }
  }

  /** Evaluate a state-local pose before the graph's optional transition blend. */
  private sampleActivation(activation: PoseActivation, tick: number, speed: number, background: OverrideMap): StatePose {
    if (activation.speedBlend) {
      const { overrides, dominant, speedBlend, loopCrossing } = activation.speedBlend.sample(tick, speed,
        clip => computeLocalTime(clip, Math.max(0, tick - activation.startTick) * 1000 / GAME_STEP_HZ * (activation.state.speed ?? 1)),
        key => background.get(key) ?? this.rest.get(key))
      return { overrides, clips: speedBlend.clips.filter(clip => clip.weight > 0), clipId: dominant.timelineId,
        clipTimeMs: dominant.timeMs, speedBlend, ...(loopCrossing && { speedBlendLooped: { ...loopCrossing, activation: activation.id } }) }
    }
    const clipId = activation.clip.timeline.id
    const clipTimeMs = gameAnimationClipTime(activation, tick)
    return { overrides: activation.clip.sample(clipTimeMs), clipId, clipTimeMs,
      clips: [{ timelineId: clipId, timeMs: clipTimeMs, weight: 1 }] }
  }

  /** Blend clip contributions above ambient animation and authored defaults.
   * The shared blender applies each channel's interpolation semantics. */
  private mix(outgoing: OutgoingPose, tick: number, speed: number, incoming: StatePose, alpha: number, background: OverrideMap): StatePose {
    const from = outgoing.interrupted ?? this.sampleActivation(outgoing.activation, tick, speed, background)
    const clips = new Map(from.clips.map(clip => [clip.timelineId, { ...clip, weight: clip.weight * (1 - alpha) }]))
    for (const clip of incoming.clips) clips.set(clip.timelineId, {
      ...clip, weight: (clips.get(clip.timelineId)?.weight ?? 0) + clip.weight * alpha,
    })
    return { ...incoming, clips: Array.from(clips.values()),
      overrides: blendOverrides(from.overrides, incoming.overrides, alpha, key => background.get(key) ?? this.rest.get(key)) }
  }
}

/** Bind an Actor-local or isolated preview sampler to a resolved source.
 * Resolve configured IK chains once and project their tips using the same
 * evaluated anchors and matrices as the sampled pose. The Game runtime
 * receives centered composition points without importing the pose evaluator.
 * No renderer, wall time or editor history is acquired by this factory. */
export function createGameActorAnimator(scene: ChronoScene, binding?: GameAnimationControllerSource,
  chains: readonly GameIKChainRef[] = []): GameAnimationSampler {
  const configured = new Map(chains.map(chain => [chain.upperId, resolveGameIKChain(scene, chain)]))
  const sampler = binding ? new GameActorAnimator(scene, binding) : createGameTimelineAnimator(scene)
  if (!configured.size) return sampler
  return {
    sample: sampler.sample.bind(sampler),
    point: sampler.point.bind(sampler),
    dispose: sampler.dispose.bind(sampler),
    ikTip(sample, chainId) {
      const chain = configured.get(chainId)
      if (!chain) throw new Error(`The sampled pose has no IK chain "${chainId}".`)
      const { lower, ik } = chain
      const anchorX = getLayerValue(sample.overrides, lower.id, 'transform.anchorX', lower.transform.anchorX)
      const anchorY = getLayerValue(sample.overrides, lower.id, 'transform.anchorY', lower.transform.anchorY)
      return sampler.point(sample, lower.id, { x: ik.tip.x + anchorX, y: ik.tip.y + anchorY })
    },
  }
}
