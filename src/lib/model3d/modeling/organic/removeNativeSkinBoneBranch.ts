import { scaleSkinInfluences } from '../../../animation/skin/skinInfluences'
import { nativeBoneBranch } from '../../rig/nativeSkeletonAuthoring'
import { assertNativeSkinSource, nativeRestFingerprint, type NativeSkinSource, type SkinInfluence } from './nativeSkinSource'

/** Remove one native branch and all scoped references in an immutable Skin.
 * Remaining weighted influences keep their relative proportions. Vertices
 * without survivors use the unchanged mesh input. Surviving inverse bind
 * matrices, poses, corrective deltas and lock flags retain their identities.
 * A corrective driven by a removed bone is preserved with zero weight so it
 * can be reassigned. The last branch removes the owning Skin. */
export function removeNativeSkinBoneBranch(source: NativeSkinSource, boneId: string): NativeSkinSource | null {
  const removed = nativeBoneBranch(source.bones, boneId)
  if (!removed.size) return source
  const bones = source.bones.filter(bone => !removed.has(bone.id))
  if (!bones.length) return null

  const weights: Record<string, readonly SkinInfluence[]> = {}
  for (const [vertex, row] of Object.entries(source.weights)) {
    const remaining = row.filter(influence => !removed.has(influence.boneId))
    if (remaining.length) weights[vertex] = remaining.length === row.length ? row : scaleSkinInfluences(remaining, 1)
  }
  const next: NativeSkinSource = {
    ...source,
    bones,
    weights,
    bind: {
      ...source.bind,
      restFingerprint: nativeRestFingerprint(bones),
      inverseBind: Object.fromEntries(bones.map(bone => [bone.id, source.bind.inverseBind[bone.id]])),
    },
    ...(source.lockedBoneIds && { lockedBoneIds: source.lockedBoneIds.filter(id => !removed.has(id)) }),
    ...(source.fkHelperBoneIds && { fkHelperBoneIds: source.fkHelperBoneIds.filter(id => !removed.has(id)) }),
    morphs: source.morphs.map(morph => {
      if (!morph.driver || !removed.has(morph.driver.boneId)) return morph
      const { driver: _driver, ...rest } = morph
      return { ...rest, weight: 0 }
    }),
  }
  assertNativeSkinSource(next)
  return next
}
