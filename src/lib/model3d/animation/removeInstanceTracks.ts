import type { Timeline } from '../../types'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'

/** Drop private clip tracks addressed to removed 3D model instances. Track
 * targets are parsed as layer paths, so another instance or similarly prefixed
 * ID stays intact. This produces new timeline records without mutating input. */
export function removeModelInstanceTracks(timelines: readonly Timeline[], instanceIds: readonly string[]): Timeline[] {
  return removeModelObjectTracks(timelines, instanceIds, [])
}

/** Remove private clip tracks owned by deleted scene objects. Stable ID
 * prefixes prevent reordering or a similarly named ID from changing ownership. */
export function removeModelObjectTracks(timelines: readonly Timeline[], instanceIds: readonly string[],
  primitiveIds: readonly string[], sceneObjectIds: readonly string[] = [], removedWeights: readonly string[] = []): Timeline[] {
  return removeModelTrackPrefixes(timelines, [...removedWeights, ...instanceIds.map(id => `model3d.content.instances.${id}.`),
    ...primitiveIds.map(id => `model3d.modeling.objectsById.${id}.`),
    ...sceneObjectIds.map(id => `model3d.sceneObjects.objectsById.${id}.`)])
}

/** Remove only this instance's IK keys when its saved IK mapping is removed. */
export function removeModelIkTracks<Clip extends Timeline>(timelines: readonly Clip[], instanceId: string): Clip[] {
  return removeModelTrackPrefixes(timelines, [`model3d.content.instances.${instanceId}.rig.ik.`])
}

/** Preserve timeline and track identity where no whole property prefix matches. */
function removeModelTrackPrefixes<Clip extends Timeline>(timelines: readonly Clip[], prefixes: readonly string[]): Clip[] {
  if (!prefixes.length) return Array.from(timelines)
  return timelines.map(clip => {
    const tracks = clip.tracks.filter(track => {
      const target = parseTrackTarget(track.target)
      return !target || target.entityType !== 'layer' || !prefixes.some(prefix => target.propertyPath.startsWith(prefix))
    })
    return tracks.length === clip.tracks.length ? clip : { ...clip, tracks }
  })
}
