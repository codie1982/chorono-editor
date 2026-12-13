import { nextKfId } from '../defaults'
import type { ChronoScene, Keyframe } from '../types'

/** Old project JSON can lack the editor's required key identity. */
function missingId(key: Keyframe): boolean {
  return typeof key.id !== 'string' || !key.id.trim()
}

/** Create one key migration per opened document. Matching missing keys in
 * restored Undo/Redo snapshots reuse their new ID by timeline, target, time
 * in milliseconds and occurrence at that time. A historical move without
 * an ID cannot be inferred. Existing IDs and source order remain untouched.
 *
 * Returns the original scene for current input. Only affected timeline,
 * track and key records are copied. No commands or author stamps are added.
 */
export function createLegacyKeyframeNormalizer() {
  const assigned = new Map<string, string>()
  return (scene: ChronoScene): ChronoScene => {
    if (!scene.timelines?.some(t => t.tracks.some(track => track.keyframes.some(missingId)))) return scene
    const used = new Set<string>()
    for (const timeline of scene.timelines) for (const track of timeline.tracks) {
      for (const key of track.keyframes) if (!missingId(key)) used.add(key.id)
    }
    const timelines = scene.timelines.map(timeline => {
      if (!timeline.tracks.some(track => track.keyframes.some(missingId))) return timeline
      const tracks = timeline.tracks.map(track => {
        if (!track.keyframes.some(missingId)) return track
        const occurrences = new Map<number, number>()
        const keyframes = track.keyframes.map(key => {
          if (!missingId(key)) return key
          const occurrence = occurrences.get(key.timeMs) ?? 0
          occurrences.set(key.timeMs, occurrence + 1)
          const address = JSON.stringify([timeline.id, track.target, key.timeMs, occurrence])
          let id = assigned.get(address)
          while (!id || used.has(id)) id = nextKfId()
          assigned.set(address, id)
          used.add(id)
          return { ...key, id }
        })
        return { ...track, keyframes }
      })
      return { ...timeline, tracks }
    })
    return { ...scene, timelines }
  }
}
