import { assertFollowPathOffset, isFollowPathOffset } from '../../path/followPathOffsets'
import type { LayerLookup } from '../../scene/LayerIndex'
import type { AnimatableValue, ChronoScene } from '../../types'
import { parseTrackTarget } from '../TrackTargetParser'

/** Resolve a full Timeline address before authoring offset keys. Unrelated
 * keys pass through. Detached tracks may still be removed or rebound, but
 * new values require a follower. Batch callers borrow their source index. */
export function assertFollowPathOffsetKey(scene: ChronoScene, target: string, value: AnimatableValue, lookup?: LayerLookup): void {
  if (!target.includes('.followPath.offset')) return
  const ref = parseTrackTarget(target)
  if (ref?.entityType !== 'layer' || !isFollowPathOffset(ref.propertyPath)) return
  const layer = lookup ? lookup.get(ref.entityId) : scene.layers.find(item => item.id === ref.entityId)
  if (!layer) throw new Error('Follow Path target layer does not exist.')
  assertFollowPathOffset(layer, ref.propertyPath, value)
}
