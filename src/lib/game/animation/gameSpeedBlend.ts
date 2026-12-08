import type { AnimatableValue, Timeline } from '../../types'
import type { ChronoSpeedBlend } from '../../types/statemachine-chorono'
import { blendOverrides } from '../../statemachine/blend'
import type { OverrideMap } from '../../evaluator'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { PreparedGameAnimationClip } from './GameActorAnimatorClips'
import type { GameAnimationFrameSample } from './contracts'

interface SpeedPose {
  readonly overrides: OverrideMap
  readonly speedBlend: NonNullable<GameAnimationFrameSample['speedBlend']>
  readonly dominant: NonNullable<GameAnimationFrameSample['speedBlend']>['clips'][number]
  readonly loopCrossing?: { readonly previousLoop: number; readonly loop: number }
}

/** Actor-local phase clock for one activation. The incoming and outgoing
 * states own separate clocks. Repeated reads of a tick return the same pose. */
export class GameSpeedBlendPlayer {
  private readonly points: readonly { speed: number; clip: PreparedGameAnimationClip }[]
  private cycle = 0
  private tick: number
  private pose?: SpeedPose

  constructor(blend: ChronoSpeedBlend, clipFor: (id: string) => PreparedGameAnimationClip, startTick: number,
    private readonly rate: number) {
    this.points = blend.samples.map(sample => ({ speed: sample.speed, clip: clipFor(sample.timelineId) }))
    this.tick = startTick
  }

  /** Sample only the two adjacent points. Normalize the moving samples'
   * frequencies so fading toward Idle does not slow the authored gait cycle. */
  sample(tick: number, speed: number, idleTime: (clip: Timeline) => number,
    rest: (key: string) => AnimatableValue | undefined): SpeedPose {
    if (tick === this.tick && this.pose) return this.pose
    const { points } = this
    const upper = points.findIndex(point => point.speed >= speed)
    const to = upper === -1 ? points.length - 1 : upper
    const from = upper <= 0 || points[to].speed === speed ? to : to - 1
    const alpha = from === to ? 0 : (speed - points[from].speed) / (points[to].speed - points[from].speed)
    const weights = points.map((_, index) => index === from ? 1 - alpha : index === to ? alpha : 0)
    const moving = points.slice(1)
    const movingWeight = 1 - weights[0]
    const previousLoop = Math.floor(this.cycle)
    if (movingWeight > 0 && tick > this.tick) {
      const frequency = moving.reduce((sum, point, index) => sum + weights[index + 1] / point.clip.timeline.durationMs, 0)
      this.cycle += (tick - this.tick) * (1000 / GAME_STEP_HZ) * (frequency / movingWeight) * this.rate
      const boundary = Math.round(this.cycle)
      if (boundary > previousLoop && Math.abs(boundary - this.cycle) <= 1e-12) this.cycle = boundary
    }
    this.tick = tick
    const loop = Math.floor(this.cycle)
    if (!Number.isSafeInteger(loop)) throw new RangeError('The Speed Blend phase exceeds its finite clock range.')
    const phase = this.cycle - loop
    const clips = points.map(({ speed: pointSpeed, clip }, index) => ({ timelineId: clip.timeline.id, speed: pointSpeed,
      weight: weights[index], timeMs: pointSpeed ? phase * clip.timeline.durationMs : idleTime(clip.timeline) }))
    const lowerPose = points[from].clip.sample(clips[from].timeMs)
    this.pose = { overrides: from === to ? lowerPose
      : blendOverrides(lowerPose, points[to].clip.sample(clips[to].timeMs), alpha, rest),
      speedBlend: { phase, clips }, dominant: clips[alpha > .5 ? to : from],
      ...(loop > previousLoop && { loopCrossing: { previousLoop, loop } }) }
    return this.pose
  }
}
