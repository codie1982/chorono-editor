// ── RuntimeSceneLoader ────────────────────────────────────────────────────────
//
// Decode and validate a runtime source before handing it to a Player.

import type { ChronoScene } from '@/lib/types'
import { isChoronoScene, validateSceneJsonValue } from '../format/scene/SceneJsonConverter'
export { reconcileStateMachines } from './reconcileStateMachines'

/** Read a hosted/embedded bare scene or v1.0 runtime package. Source/version
 * validation is shared with the editor. Legacy scenes keep IDs, times and
 * fields verbatim. Envelope versions are checked before their payload is used.
 * The caller owns URL resolution, compatibility checks and player state. */
export function decodeRuntimeScene(value: unknown): ChronoScene {
  if (isChoronoScene(value, true)) return validateSceneJsonValue(value, true)
  if (value && typeof value === 'object' && 'runtime' in value) {
    if (!('version' in value) || value.version !== '1.0') throw new Error('Unsupported runtime package version. Expected 1.0.')
    return validateSceneJsonValue(value.runtime, true)
  }
  return validateSceneJsonValue(value, true)
}
