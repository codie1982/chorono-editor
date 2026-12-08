import { createEvaluatedWorldMatrixResolver } from '@/lib/geometry/evaluatedWorldMatrix'
import { ChronoPlayer } from '@/lib/player/ChronoPlayer'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import type { ChronoScene } from '@/lib/types'
import type { GameAnimationSampler } from '../animation/contracts'
import type { RigGoalOverrides } from '../../rig2d/frame'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameHandPoseSampler } from '../behavior/handPoseSampler'

/** Evaluate the pinned 2D composition with the shared Player and IK stack.
 * No render adapter, audio or media handles are acquired by this sampler. */
export function createGameHandPoseSampler(scene: ChronoScene): GameHandPoseSampler {
  return createCompositionFrames(scene)
}

/** One headless 2D Player for ordinary Game art and rig-only Actors. */
function createCompositionFrames(scene: ChronoScene) {
  const layers = new LayerIndex(scene.layers)
  const { durationMs, width, height } = scene.composition
  let clockMs = 0
  const playback = new ChronoPlayer(scene, null, { now: () => clockMs })
  let matrixFor: ReturnType<typeof createEvaluatedWorldMatrixResolver> | undefined
  return {
    sample(timeMs: number, goals?: RigGoalOverrides) {
      clockMs = timeMs
      const time = durationMs > 0 ? timeMs % durationMs : timeMs
      const { overrides, paramValues } = playback.tick(time, goals)
      matrixFor = createEvaluatedWorldMatrixResolver(scene, time, overrides, layers)
      return { timeMs: time, overrides, paramValues }
    },
    point(layerId: string, offset: Parameters<GameHandPoseSampler['point']>[1]) {
      const layer = layers.get(layerId)
      if (!matrixFor || !layer) throw new Error('The linked Hand Point layer has no evaluated pose.')
      const point = matrixFor(layer).applyToPoint(offset)
      return { x: point.x - width / 2, y: point.y - height / 2 }
    },
    dispose() { playback.destroy(); matrixFor = undefined },
  }
}

/** Use the normal 2D timeline clock when an Actor has IK and no explicit
 * Game Animation Controller. The pose remains owned by the current tick. */
export function createGameTimelineAnimator(scene: ChronoScene): GameAnimationSampler {
  const frames = createCompositionFrames(scene)
  return {
    sample(tick, speed, grounded, goals) {
      const frame = frames.sample(tick * 1000 / GAME_STEP_HZ, goals)
      return { ...frame, tick, speed, grounded, stateId: '', clipId: '', activation: 1, clipTimeMs: frame.timeMs }
    },
    point: (_sample, layerId, offset) => frames.point(layerId, offset),
    dispose: frames.dispose,
  }
}
