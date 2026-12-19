import type { ResourceBudget } from './ResourceBudget'
export type MemoryPressure = 'normal' | 'elevated' | 'critical'

/** Only the trusted Desktop bridge can shrink the managed target. The
 * ceiling is immutable. Never evict active work or change the render preset. */
export function adaptBudget(budget: ResourceBudget, ceiling: number, level: MemoryPressure) {
  const factor = level === 'critical' ? 0.25 : level === 'elevated' ? 0.6 : 1
  budget.setTargetBytes(Math.floor(ceiling * factor))
  if (level === 'critical') budget.reclaimIdle()
}
