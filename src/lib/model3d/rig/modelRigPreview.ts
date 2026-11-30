import type { ModelFaceSettings } from '../face/modelFaceSource'
import type { ModelVector } from '../content/types'

import type { ModelIkSettings } from './modelRigSource'

/** Editor-only FK, facial and IK overrides. Bone rotations are local delta
 * degrees. Morph weights are keyed by imported node and morph index. */
export interface ModelRigPreview {
  instanceId: string
  revision: string
  rotations: Readonly<Record<string, ModelVector>>
  morphWeights: Readonly<Record<string, Readonly<Record<number, number>>>>
  ik?: ModelIkSettings
  face?: ModelFaceSettings
}
