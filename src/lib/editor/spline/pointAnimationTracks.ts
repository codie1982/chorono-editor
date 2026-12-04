import type { ChronoScene, Layer } from '@/lib/types'
import type { SplinePathData } from '@/lib/types/spline'
import { isPlainSplineCoordinateTrack } from '@/lib/spline/edit/authoringGuard'
import { splineCoordinateAddress } from '@/lib/spline/animation/splineCoordinateAddress'

/** Exact owned point/handle tracks in every timeline, pruned only when their
 * source IDs disappear. Preserve unaffected timeline/track identity and order. */
export function timelineWithoutRemovedSplineCoordinates(scene: ChronoScene, layer: Layer, before: SplinePathData, after: SplinePathData) {
  const prefix = `layers.${layer.id}.`
  let changed = false
  const timelines = scene.timelines.map(timeline => {
    const tracks = timeline.tracks.filter(track => {
      if (!track.target.startsWith(prefix)) return true
      const address = splineCoordinateAddress(track.target.slice(prefix.length))
      return !address || !before[address.family][address.id] || !!after[address.family][address.id] || !isPlainSplineCoordinateTrack(scene, layer, track)
    })
    if (tracks.length === timeline.tracks.length) return timeline
    changed = true
    return { ...timeline, tracks }
  })
  return changed ? timelines : scene.timelines
}
