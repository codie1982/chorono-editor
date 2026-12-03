import type { ChronoScene } from '@/lib/types'
import { StateMachineRuntime } from '@/lib/statemachine'

/** Reconcile already-admitted definitions. A supplied map keeps each live
 * machine's current state across a scene reload and removes obsolete IDs. */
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
  for (const id of Array.from(map.keys())) if (!seen.has(id)) map.delete(id)
  return map
}
