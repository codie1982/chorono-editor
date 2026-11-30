import type { ChronoScene } from '../../types'

/** Select authored timelines without advancing an interactive state machine.
 * Source layers and dependency references are borrowed. Composition time is
 * unchanged. Empty or unknown selections are errors rather than empty renders. */
export function selectRenderTimelines(scene: ChronoScene, timelineIds?: readonly string[]): ChronoScene {
  if (!timelineIds) return scene
  const ids = new Set(timelineIds)
  const timelines = scene.timelines.filter(timeline => ids.has(timeline.id))
  if (!ids.size || timelines.length !== ids.size) throw new Error('Requested timeline does not exist.')
  return { ...scene, timelines, stateMachines: [] }
}
