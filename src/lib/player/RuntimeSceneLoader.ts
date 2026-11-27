// ── RuntimeSceneLoader ────────────────────────────────────────────────────────
//
// Prepares a ChronoScene for playback. Currently this reconciles the scene's
// state-machine definitions into live StateMachineRuntime instances (the same
// reconciliation useSMRuntime does in the editor, minus React). Kept separate
// from ChronoPlayer so loading a runtime bundle (.chrb / RuntimeAnimation JSON →
// ChronoScene) can grow here without touching the player loop.

import type { ChronoScene } from '@/lib/types'
import { StateMachineRuntime } from '@/lib/statemachine'
import { isChoronoScene, validateSceneJsonValue } from '../format/scene/SceneJsonConverter'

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

/**
 * Build or update StateMachineRuntime instances to match the scene's machine
 * definitions. Passing the previous map preserves live currentState across a
 * reload while picking up structural changes.
 */
export function reconcileStateMachines(
  scene: ChronoScene,
  existing?: Map<string, StateMachineRuntime>,
): Map<string, StateMachineRuntime> {
  const map = existing ?? new Map<string, StateMachineRuntime>()
  const seen = new Set<string>()

  for (const def of scene.stateMachines ?? []) {
    seen.add(def.id)
    const current = map.get(def.id)
    if (current) current.sync(def)
    else map.set(def.id, new StateMachineRuntime(def))
  }

  for (const id of Array.from(map.keys())) {
    if (!seen.has(id)) map.delete(id)
  }
  return map
}
