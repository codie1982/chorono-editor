import type { ModelVector } from '../content/types'

/** A temporary one- or two-link IK test. Offsets are in the normalized,
 * instance-local rig frame. The target is offset from the sampled tip and
 * the pole is offset from the sampled chain root. */
export interface ModelIkPreview {
  tipId: string
  chainLength: 1 | 2
  targetOffset: ModelVector
  poleOffset: ModelVector
  influence: number
}

/** Editor-only FK, facial and IK overrides. Bone rotations are local delta
 * degrees. Morph weights are keyed by imported node and morph index. */
export interface ModelRigPreview {
  instanceId: string
  revision: string
  rotations: Readonly<Record<string, ModelVector>>
  morphWeights: Readonly<Record<string, Readonly<Record<number, number>>>>
  ik?: ModelIkPreview
}
