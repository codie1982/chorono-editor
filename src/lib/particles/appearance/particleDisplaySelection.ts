import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { ParticleRandom } from '../runtime/ParticleRandom'
import { MAX_PARTICLE_DISPLAY_LIMIT, type ParticleDisplayLimits } from '../types/ParticleRenderingTypes'

type DrawCandidate = { readonly alive: boolean; readonly particleId: string }

/** Frame-local submission limits; no rendered sample, capture, or playback state is retained. */
function counts(alive: number, capacity: number) {
  const submitted = Math.min(alive, capacity)
  return { capacity, submitted, dropped: alive - submitted }
}

/** Count both Canvas2D drawing profiles from the same complete physical frame. */
export function particleDisplayCounts(particles: readonly DrawCandidate[], limits?: ParticleDisplayLimits) {
  let alive = 0
  for (const particle of particles) if (particle.alive) alive++
  return {
    alive,
    viewport: counts(alive, limits?.viewport ?? MAX_PARTICLE_DISPLAY_LIMIT),
    final: counts(alive, limits?.final ?? MAX_PARTICLE_DISPLAY_LIMIT),
  }
}

/** Choose a stable ranked subset of living physical samples and keep their frame order for blending.
 * Full capacity avoids ranking. For a reduced capacity only one bounded ranking per draw is needed.
 * Decimal uint64 IDs stay strings; ranking has its own random stream and never advances appearance
 * or solver RNG. Exact score ties use ID order, independent of input row order. */
export function selectParticleDisplay<T extends DrawCandidate>(particles: readonly T[], seed: number,
  limits?: ParticleDisplayLimits, finalOutput = false): T[] {
  const capacity = limits?.[finalOutput ? 'final' : 'viewport'] ?? MAX_PARTICLE_DISPLAY_LIMIT
  if (!capacity) return []
  const alive = particles.filter(particle => particle.alive)
  if (alive.length <= capacity) return alive
  const seedKey = String(seed)
  const ranked = alive.map(({ particleId }) => ({
    particleId,
    rank: new ParticleRandom(parseInt(hashCanonicalRecords('particle-display-v1', [seedKey, particleId]).slice(0, 8), 16)).next(),
  }))
  ranked.sort((a, b) => (a.rank - b.rank) || (a.particleId < b.particleId ? -1 : a.particleId > b.particleId ? 1 : 0))
  const included = new Set(ranked.slice(0, capacity).map(entry => entry.particleId))
  return alive.filter(particle => included.has(particle.particleId))
}
