import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getAllParticlePresets } from '../presets'
import { computeSpawnParams } from '../runtime/ParticleSpawner'
import { ParticleEvaluator } from '../runtime/ParticleEvaluator'
import { ParticlePool } from '../runtime/ParticlePool'
import type { ParticleEmitterData } from '../types'

/**
 * Freeze the accepted v0.6.0 numerical/render-input baseline, including complete
 * alive sets at loop/expiry boundaries. Round floats to 9 decimal places to avoid
 * last-bit platform trig differences; hashes cover every particle, not a sample.
 * This fixture does not claim pixel-render or GPU acceptance.
 */
function frame(config: ParticleEmitterData, timeMs: number, pool?: ParticlePool) {
  const particles = computeSpawnParams(config, timeMs, pool)
  const evaluator = new ParticleEvaluator(config)
  // Preserve the current renderer's raw relative-time safety check, including
  // its post-loop behavior; normalizing this here would hide a legacy difference.
  for (const particle of particles) if (particle.isAlive(timeMs)) evaluator.evaluate(particle, timeMs)
  const json = JSON.stringify(particles, (_key, value) => typeof value === 'number' ? Number(value.toFixed(9)) : value)
  const result = { timeMs, count: particles.length, renderEligibleCount: particles.filter(particle => particle.isAlive(timeMs)).length,
    digest: createHash('sha256').update(json).digest('hex') }
  pool?.releaseAll(particles)
  return result
}

describe('v0.6.0 legacy analytical particle baseline', () => {
  it('preserves all eight built-in presets without mutating source or depending on pool/seek order', () => {
    const presets = getAllParticlePresets().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    expect(presets).toHaveLength(8)
    const baseline = presets.map(preset => {
      const config = preset.createData(), before = JSON.stringify(config), pool = new ParticlePool()
      const times = [0, 250, 750, 1500, 3500]
      const forward = times.map(time => frame(config, time))
      expect([...times].reverse().map(time => frame(config, time, pool)).reverse()).toEqual(forward)
      expect(JSON.stringify(config)).toBe(before)
      return { preset: preset.id, frames: forward }
    })
    expect(baseline).toMatchSnapshot()
  })

  it('keeps legacy ceil emission at t>0 separate from the new fractional scheduler', () => {
    const config = getAllParticlePresets().find(preset => preset.id === 'rainLines')!.createData()
    config.emitter.ratePerSecond = 2.5
    config.random.delayRandomness = 0
    expect(computeSpawnParams(config, 1).map(particle => particle.id)).toEqual([1])
  })
})
