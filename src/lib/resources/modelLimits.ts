/** Desktop main supplies the same immutable launch information to Next and
 * preload. No project, browser storage or client build flag sets a byte cap. */
export type MemoryMode = 'auto' | 'standard' | 'medium' | 'studio'
interface DesktopMemory {
  gib: number
  mode: MemoryMode
  preference(): MemoryMode
  save(mode: MemoryMode): Promise<boolean>
}
declare global {
  interface Window { choronoModelMemory?: DesktopMemory }
}

const MiB = 1024 ** 2
const profiles = {
  standard: { input: 16, decoded: 96, elements: 2_000_000, instances: 8, queue: 32, cache: 128, shared: 512 },
  medium: { input: 160, decoded: 576, elements: 24_000_000, instances: 24, queue: 32, cache: 2048, shared: 2816 },
  studio: { input: 320, decoded: 1152, elements: 48_000_000, instances: 48, queue: 64, cache: 4864, shared: 5632 },
}

export function limitsFor(gib: number, mode: string) {
  const ram = Number.isSafeInteger(gib) ? gib : 0
  const tier = ram >= 8 && (mode === 'auto' || mode === 'studio') ? 'studio'
    : ram >= 6 && (mode === 'auto' || mode === 'medium') ? 'medium' : 'standard'
  const p = profiles[tier]
  return Object.freeze({ ...p, tier, large: tier !== 'standard', input: p.input * MiB,
    decoded: p.decoded * MiB, cache: p.cache * MiB, shared: p.shared * MiB })
}

function startupLimits() {
  if (typeof window !== 'undefined') {
    const desktop = window.choronoModelMemory
    return desktop ? limitsFor(desktop.gib, desktop.mode) : limitsFor(0, 'standard')
  }
  const [gib, mode] = (typeof process !== 'undefined' && process.env.CHORONO_MODEL_MEMORY || '').split(',')
  return limitsFor(Number(gib), mode)
}

export const modelLimits = startupLimits()
