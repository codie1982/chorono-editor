import type { ChronoScene } from '../../../types'

export interface SplineEditFrameOptions {
  readonly timeMs?: number
  readonly timelineIds?: readonly string[]
}

/** Borrow the input scene or restrict evaluation to an explicit Timeline set.
 * Composition milliseconds and Timeline IDs have the same meaning for native
 * plans and isolated scripts. This does not tick a state machine or edit source. */
export function splineEditFrameScene(scene: ChronoScene, options: SplineEditFrameOptions): ChronoScene {
  const { timeMs = 0, timelineIds } = options
  if (!Number.isFinite(timeMs) || timeMs < 0) throw new Error('Spline evaluation time must be nonnegative milliseconds.')
  if (timelineIds && (!Array.isArray(timelineIds) || !timelineIds.length || new Set(timelineIds).size !== timelineIds.length
      || timelineIds.some(id => !scene.timelines.some(timeline => timeline.id === id))))
    throw new Error('Choose unique existing nonempty timelineIds.')
  if (scene.stateMachines?.length && !timelineIds)
    throw new Error('Specify timelineIds for deterministic spline edits in a state-machine scene.')
  return timelineIds ? { ...scene, timelines: scene.timelines.filter(timeline => timelineIds.includes(timeline.id)), stateMachines: [] } : scene
}
