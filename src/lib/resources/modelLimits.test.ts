import { expect, it } from 'vitest'
import { limitsFor, modelLimits } from './modelLimits'

const MiB = 1024 ** 2
it('keeps the web and missing hardware on the original limits', () => {
  expect(modelLimits).toEqual(limitsFor(0, 'auto'))
  for (const ram of [0, 4, NaN, Infinity, -1]) {
    expect(limitsFor(ram, 'studio')).toMatchObject({ large: false, input: 16 * MiB, decoded: 96 * MiB,
      cache: 128 * MiB, shared: 512 * MiB, instances: 8, elements: 2_000_000 })
  }
})

it('fits the original Ada profile at 8 GiB and caps automatic selection', () => {
  expect(limitsFor(6, 'auto')).toMatchObject({ tier: 'medium', instances: 24 })
  expect(limitsFor(8, 'auto')).toMatchObject({ tier: 'studio', input: 320 * MiB, decoded: 1152 * MiB,
    cache: 4864 * MiB, shared: 5632 * MiB, instances: 48, elements: 48_000_000, queue: 64 })
  expect(limitsFor(64, 'auto')).toEqual(limitsFor(8, 'studio'))
  expect(limitsFor(8, 'medium')).toEqual(limitsFor(6, 'auto'))
  expect(limitsFor(8, 'standard')).toEqual(modelLimits)
  expect(limitsFor(8, 'invalid')).toEqual(modelLimits)
  for (const gib of [4, 6, 8, 16]) {
    const p = limitsFor(gib, 'auto')
    expect(p.cache + p.input).toBeLessThan(p.shared)
    expect(p.shared).toBeLessThan(gib * 1024 ** 3 * 0.7)
    expect(p.queue).toBeGreaterThanOrEqual(p.instances)
  }
})
