/** Desktop main supplies the same immutable launch information to Next and
 * preload. No project, browser storage or client build flag sets a byte cap. */
export type MemoryMode = 'auto' | 'standard' | 'medium' | 'studio'
interface DesktopMemory {
  gib: number
  mode: MemoryMode
  onPressure?(notify: (level: import('./budget/pressure').MemoryPressure) => void): () => void
  preference(): MemoryMode
  save(mode: MemoryMode): Promise<boolean>
}
declare global {
  interface Window { choronoModelMemory?: DesktopMemory }
}

import { limitsFor } from './modelProfiles.cjs'
export { limitsFor }

function startupLimits() {
  if (typeof window !== 'undefined') {
    const desktop = window.choronoModelMemory
    return desktop ? limitsFor(desktop.gib, desktop.mode) : limitsFor(0, 'standard')
  }
  const [gib, mode] = (typeof process !== 'undefined' && process.env.CHORONO_MODEL_MEMORY || '').split(',')
  return limitsFor(Number(gib), mode)
}

export const modelLimits = startupLimits()
