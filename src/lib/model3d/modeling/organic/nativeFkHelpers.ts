import type { ModelVector } from '../../content/types'
import type { NativeSkinSource } from './nativeSkinSource'

/** Resolve the active bone or its entire branch in source order. Input is
 * an admitted acyclic rig. The resulting IDs remain scoped to the Skin. */
export function nativeFkTargets(source: NativeSkinSource, boneId: string, branch: boolean): readonly string[] {
  const parents = new Map(source.bones.map(bone => [bone.id, bone.parentId]))
  return source.bones.filter(bone => {
    let id: string | null | undefined = bone.id
    while (id) {
      if (id === boneId) return true
      if (!branch) return false
      id = parents.get(id)
    }
    return false
  }).map(bone => bone.id)
}

/** Add missing helper bindings, or remove the requested bindings in one
 * source change. A helper addresses its bone by ID, with no copied pose. */
export function assignNativeFkHelpers(source: NativeSkinSource, boneIds: readonly string[], enabled: boolean): NativeSkinSource {
  const helpers = new Set(source.fkHelperBoneIds), bones = new Set(source.bones.map(bone => bone.id))
  for (const id of boneIds) {
    if (!bones.has(id)) throw new Error('Choose an existing native bone for the FK helper.')
    if (enabled) helpers.add(id)
    else helpers.delete(id)
  }
  return { ...source, fkHelperBoneIds: Array.from(helpers) }
}

/** Edit a bound helper by writing its bone's existing local XYZ pose delta
 * in degrees. Other bones, rest transforms and binding stay unchanged. */
export function rotateNativeFkHelper(source: NativeSkinSource, id: string, axis: keyof ModelVector, value: number): NativeSkinSource {
  if (!source.fkHelperBoneIds?.includes(id)) throw new Error('Create an FK helper for this bone first.')
  return { ...source, bones: source.bones.map(bone => bone.id === id
    ? { ...bone, poseDelta: { ...bone.poseDelta, rotation: { ...bone.poseDelta.rotation, [axis]: value } } }
    : bone) }
}
