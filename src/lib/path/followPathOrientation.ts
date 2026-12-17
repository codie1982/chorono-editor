import type { FollowPath } from '../types'

/** Merge a follower's orientation settings without touching its guide or offsets.
 * A normal faces 90° before the tangent in composition coordinates, so enabling
 * it also enables alignment. Explicitly disabling alignment clears both flags.
 * Omitted options preserve the old settings. Invalid flags throw before editing. */
export function withFollowPathOrientation(current: FollowPath,
  patch: Pick<FollowPath, 'orientToPath' | 'orientToNormal'>): FollowPath {
  const { orientToPath, orientToNormal } = patch
  if ([orientToPath, orientToNormal].some(value => value !== undefined && typeof value !== 'boolean'))
    throw new Error('Motion orientation must be boolean.')
  if (orientToPath === false) return { ...current, orientToPath: false, orientToNormal: false }
  if (orientToNormal === true) return { ...current, orientToPath: true, orientToNormal: true }
  return {
    ...current,
    ...(orientToPath !== undefined ? { orientToPath } : {}),
    ...(orientToNormal !== undefined ? { orientToNormal } : {}),
  }
}
