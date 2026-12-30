import type { Timeline } from '../../../types'
import { parseTrackTarget, rebuildTrackTarget } from '../../../timeline/TrackTargetParser'
import { nextKfId } from '../../../defaults'
import { remapPrimitiveChannel } from '../../animation/modelPrimitiveChannels'
import { copiedLookAtWeight } from '../../links/lookAtWeight'
import type { ModelVector } from '../../content/types'

/** Reuse 2D Copy's typed target codec, key-ID allocator and key/easing format
 * for model-local object tracks. Only the specified owner is copied. Offset
 * translates absolute position keys once; times/easing and source keys stay
 * intact. IDs are reserved across all supplied clips, bounded at 8192 total.
 * Prepared output is immutable command-owned data, reused by every Redo. */
export function copyModelTracks<T extends Timeline>(clips: readonly T[], ownerId: string, ids: Readonly<Record<string, string>>, offset: ModelVector): T[] {
  const remap=(path:string)=>copiedLookAtWeight(remapPrimitiveChannel(path,ids),'native',ids)
  const used = new Set(clips.flatMap(clip => clip.tracks.flatMap(track => track.keyframes.map(key => key.id))))
  const nextKey = () => { let id = nextKfId(); while (used.has(id)) id = nextKfId(); used.add(id); return id }
  const count = clips.reduce((sum, clip) => sum + clip.tracks.reduce((total, track) => {
    const parsed = parseTrackTarget(track.target)
    return total + (parsed?.entityType === 'layer' && parsed.entityId === ownerId && remap(parsed.propertyPath) !== parsed.propertyPath ? track.keyframes.length : 0)
  }, 0), 0)
  const existing = clips.reduce((sum, clip) => sum + clip.tracks.reduce((total, track) => {
    const parsed = parseTrackTarget(track.target)
    return total + (parsed?.entityType === 'layer' && parsed.entityId === ownerId && parsed.propertyPath.startsWith('model3d.') ? track.keyframes.length : 0)
  }, 0), 0)
  if (existing + count > 8192) throw new Error('Copy exceeds the 8192 native clip key budget.')
  return clips.map(clip => ({ ...clip, tracks: [...clip.tracks, ...clip.tracks.flatMap(track => {
    const parsed = parseTrackTarget(track.target)
    if (!parsed || parsed.entityType !== 'layer' || parsed.entityId !== ownerId) return []
    const propertyPath = remap(parsed.propertyPath)
    if (propertyPath === parsed.propertyPath) return []
    const position = /\.position\.([xyz])$/.exec(propertyPath), delta = position ? offset[position[1] as keyof ModelVector] : 0
    return [{ ...structuredClone(track), target: rebuildTrackTarget({ ...parsed, propertyPath }), keyframes: track.keyframes.map(key => ({ ...structuredClone(key), id: nextKey(),
      ...(delta && typeof key.value === 'number' ? { value: key.value + delta } : {}) })) }]
  })] }))
}
