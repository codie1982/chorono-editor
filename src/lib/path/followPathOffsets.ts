import type { PropertySchema } from '../registry/PropertySchema'
import type { Layer } from '../types'

/** Signed displacements of the follower's anchor in composition pixels.
 * These stable leaves are independent of the guide and of the legacy normal
 * distance. An omitted component on a bound follower is exactly zero. */
export const FOLLOW_PATH_OFFSETS: readonly PropertySchema[] = ['X', 'Y'].map(axis => ({
  id: 'followOffset' + axis, path: 'followPath.offset' + axis, label: 'Follow Offset ' + axis,
  group: 'Path', valueType: 'number', defaultValue: 0, step: 1, animatable: true,
}))

/** Match only the two layer-relative offset channels, never a path reference. */
export function isFollowPathOffset(path: string): boolean {
  return path === 'followPath.offsetX' || path === 'followPath.offsetY'
}

/** Offer offset controls only where an authored Follow Path binding exists.
 * The returned descriptors are shared, read-only and independent of frame time. */
export function followPathOffsetChannels(layer: Layer): readonly PropertySchema[] {
  return layer.followPath?.pathLayerId ? FOLLOW_PATH_OFFSETS : []
}

/** Guard a static write or key before committing source. Other channels are
 * left to their owners. An offset cannot implicitly create a binding. */
export function assertFollowPathOffset(layer: Layer, path: string, value: unknown): void {
  if (!isFollowPathOffset(path)) return
  if (!layer.followPath?.pathLayerId) throw new Error('Bind a Follow Path before editing ' + path + '.')
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(path + ' must be a finite number in pixels.')
}
