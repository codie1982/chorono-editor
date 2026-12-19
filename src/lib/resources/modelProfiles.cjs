const MiB = 1024 ** 2
const profiles = {
  standard: { input: 16, decoded: 96, elements: 2_000_000, instances: 8, queue: 32, cache: 128, shared: 512 },
  medium: { input: 160, decoded: 576, elements: 24_000_000, instances: 24, queue: 32, cache: 2048, shared: 2816 },
  studio: { input: 320, decoded: 1152, elements: 48_000_000, instances: 48, queue: 64, cache: 4864, shared: 5632 },
}

/**
 * Resolve a hardware-clamped profile for one process. All returned sizes
 * are bytes, apart from element, instance and queue counts.
 * @param {number} gib @param {string} mode
 */
function limitsFor(gib, mode) {
  const ram = Number.isSafeInteger(gib) ? gib : 0
  const tier = ram >= 8 && (mode === 'auto' || mode === 'studio') ? 'studio'
    : ram >= 6 && (mode === 'auto' || mode === 'medium') ? 'medium' : 'standard'
  const p = profiles[tier]
  return Object.freeze({ ...p, tier, large: tier !== 'standard', input: p.input * MiB,
    decoded: p.decoded * MiB, cache: p.cache * MiB, shared: p.shared * MiB,
    folderInput: Math.max(64, p.input) * MiB, folderDecoded: Math.max(384, p.decoded) * MiB })
}

module.exports = { limitsFor, storedModelInstances: profiles.studio.instances }
