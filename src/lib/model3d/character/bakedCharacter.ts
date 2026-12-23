import { IDENTITY_QUATERNION, interpolateUnitQuaternion, type UnitQuaternion } from '../../geometry/UnitQuaternion'
import { computeLocalTime } from '../../timeline/playbackTime'
import type { HelperId } from '../face/helpers/source'
import type { ModelInventory } from '../content/types'

export const CHARACTER_DECODER = 'chorono-local-trs-morph-v1'
/** V2 adds effective pre-skin field weights after the unmodified TRS row. */
export const HELPER_CHARACTER_DECODER = 'chorono-local-trs-morph-helpers-v2'
export const MAX_BAKED_CHARACTER_VALUES = 350_000
export const BAKED_TRANSFORM_STRIDE = 11
export const CHARACTER_SAMPLE_RATES = [24, 30, 60] as const
export type CharacterSampleRate = typeof CHARACTER_SAMPLE_RATES[number]

/** Stable layout in decoded node order. Each node contributes local glTF
 * translation xyz, unit quaternion xyzw, scale xyz, visibility and weights. */
export interface BakedCharacterNode { readonly id: string; readonly morphs: number }
/** Single-pass, uniformly spaced samples including both ends. Loops belong
 * to playback; the stored final sample always represents the outgoing end. */
export interface BakedCharacterClip {
  readonly id: string
  readonly name: string
  readonly durationMs: number
  readonly loop: boolean
  readonly samples: number
  readonly values: readonly number[]
}
export interface BakedCharacter {
  readonly revision: string
  readonly helperIds?: readonly HelperId[]
  readonly rate: CharacterSampleRate
  readonly nodes: readonly BakedCharacterNode[]
  readonly clips: readonly BakedCharacterClip[]
}
/** One detached, revision-bound frame. Live constraints must never run on it. */
export interface BakedCharacterFrame {
  readonly helperWeights?: Readonly<Record<HelperId, number>>
  readonly revision: string
  readonly nodes: readonly BakedCharacterNode[]
  readonly values: readonly number[]
}

/** Exact source layout includes nonbone parents so their native/keyed motion
 * is composed only once, and indexes every direct mesh-local morph weight. */
export function bakedCharacterNodes(inventory: ModelInventory): readonly BakedCharacterNode[] {
  return inventory.nodes.map(node => ({ id: node.id, morphs: node.morphTargets?.length ?? 0 }))
}
/** Count scalars, including any trailing helper channels in a stored row. */
export function bakedCharacterStride(nodes: readonly BakedCharacterNode[], ids?: readonly HelperId[]): number {
  return nodes.reduce((sum, node) => sum + BAKED_TRANSFORM_STRIDE + node.morphs, ids?.length ?? 0)
}
export function bakedCharacterSampleCount(durationMs: number, rate: CharacterSampleRate): number {
  return Math.ceil(durationMs * rate / 1000) + 1
}

/** Seek in local milliseconds without mutable playback state. Linear TRS and
 * morph interpolation use neighbouring rows. Rotations use shortest-arc
 * interpolation and visibility holds the leading sample. */
export function sampleBakedCharacter(bake: BakedCharacter, clipId: string, timeMs: number): BakedCharacterFrame {
  const clip = bake.clips.find(item => item.id === clipId)
  if (!clip || !Number.isFinite(timeMs)) throw new Error('Choose a baked clip and a finite playback time.')
  const time = computeLocalTime(clip, Math.max(0, timeMs))
  const row = clip.durationMs > 0 ? time / clip.durationMs * (clip.samples - 1) : 0
  const low = Math.floor(row), high = Math.min(low + 1, clip.samples - 1), fraction = row - low
  const stride = bakedCharacterStride(bake.nodes, bake.helperIds), a = low * stride, b = high * stride
  const channels = bake.helperIds ?? []
  const end = stride - channels.length
  const values = clip.values.slice(a, a + end)
  const helperWeights = Object.fromEntries(channels.map((id, index) => {
    const from = clip.values[a + end + index], to = clip.values[b + end + index]
    return [id, from + (to - from) * fraction]
  }))
  if (fraction > 0) {
    let offset = 0
    for (const node of bake.nodes) {
      const width = BAKED_TRANSFORM_STRIDE + node.morphs
      for (let i = 0; i < width; i++) if (i < 3 || i >= 7 && i !== 10)
        values[offset + i] += (clip.values[b + offset + i] - values[offset + i]) * fraction
      const q = (index: number): UnitQuaternion => ({ kind: IDENTITY_QUATERNION.kind, x: clip.values[index], y: clip.values[index + 1],
        z: clip.values[index + 2], w: clip.values[index + 3] })
      const rotation = interpolateUnitQuaternion(q(a + offset + 3), q(b + offset + 3), fraction)
      values.splice(offset + 3, 4, rotation.x, rotation.y, rotation.z, rotation.w)
      offset += width
    }
  }
  return { revision: bake.revision, nodes: bake.nodes, values, ...(channels.length && { helperWeights }) }
}
