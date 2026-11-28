import type { Model3DData } from '../types'
import type { BakedCharacterClip } from './bakedCharacter'

/** Each private clip is baked once. A character with no private clips still
 * has one playable native range or a static evaluated pose at time zero. */
export function characterBakeSchedule(model: Model3DData): readonly Omit<BakedCharacterClip, 'samples' | 'values'>[] {
  if (model.animation?.clips.length) return model.animation.clips.map(({ id, name, durationMs, loop }) => ({ id, name, durationMs, loop }))
  const native = model.content?.instances.primary.native
  if (native?.mode === 'play') return [{ id: 'native', name: 'Native clip', durationMs: (native.outMs - native.inMs) / native.speed, loop: native.loop }]
  return [{ id: 'rest', name: 'Character pose', durationMs: 0, loop: false }]
}

/** Select the original editable inputs for an explicit bake pass. At the
 * endpoint use the outgoing pose even when the source clip normally loops. */
export function modelForCharacterBake(model: Model3DData, clipId: string): Model3DData {
  const animation = model.animation
  if (animation?.clips.length) return { ...model, animation: { ...animation,
    activeClipId: clipId, clips: animation.clips.map(clip => clip.id === clipId ? { ...clip, loop: false } : clip) } }
  const instance = model.content!.instances.primary
  if (clipId !== 'native' || !instance.native) return model
  return { ...model, content: { ...model.content!, instances: {
    primary: { ...instance, native: { ...instance.native, loop: false } },
  } } }
}
