import { adaptBudget } from './pressure'
import { modelLimits } from '../modelLimits'
import { ResourceBudget } from './ResourceBudget'
export { ResourceBudget } from './ResourceBudget'
export { ResourceBudgetGroup } from './ResourceBudgetGroup'
export type { ResourceAllocator, ResourceReservation, ResourceBudgetSnapshot, ResourceCategory } from './types'

/** Composition root for registered editor owners. This is one shared ledger,
 * not one limit per cache and not a claim about total browser/process memory. */
export const editorResourceBudget = new ResourceBudget({ maxBytes: modelLimits.shared, maxEntries: 4096 })

if (typeof window !== 'undefined') window.choronoModelMemory?.onPressure?.(level =>
  adaptBudget(editorResourceBudget, modelLimits.shared, level))
