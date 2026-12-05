import type { ChronoScene, Layer } from '../../types'
import { ParticleProgramCompiler } from '../../particles/simulation/ParticleProgramCompiler'
import { evaluatedParticleSourceHash } from '../../particles/simulation/ParticleSourceIdentity'
import { particleSceneDependencyHash } from '../../particles/adapters/ParticleSceneDependencies'
import { particlePlaybackAssetService } from '../../particles/playback/ParticlePlaybackAssetService'
import { heldParticlePlaybackTick } from '../../particles/playback/ParticlePlaybackClip'

/** Acquire a current fixed-step plane-2D simulation recording covering the
 * requested composition interval. Positions are recorded in meters. The
 * caller owns the returned lease until the last borrowed frame is consumed.
 * Held positions end at the displayed tick. Event sampling also requires the
 * following tick, which may store an earlier intra-tick hit. */
export async function acquireSurfaceParticlePlayback(scene: ChronoScene, source: Layer,
  range: { startMs: number; endMs: number }, signal: AbortSignal, sampling: 'events' | 'held' = 'events') {
  const simulation = source.particleEmitter?.simulation, playback = source.particleEmitter?.playback
  const asset = scene.assets.find(asset => asset.id === playback?.assetId)
  if (!simulation || simulation.asset.topology.spatialMode !== 'plane2d' || !playback?.enabled || !asset)
    throw new Error('Apply a 2D particle bake to the target before baking contact.')
  if (new ParticleProgramCompiler().compile(simulation).sourceHash !== playback.sourceHash ||
      particleSceneDependencyHash(scene, simulation, source.id) !== playback.dependencyHash)
    throw new Error('The particle target changed. Re-bake its playback first.')
  const lease = await particlePlaybackAssetService.acquire(asset, { signal })
  try {
    const clip = lease.value, origin = source.startMs ?? 0, step = 1000 / clip.identity.stepHz
    if (clip.identity.sourceHash !== evaluatedParticleSourceHash(playback.sourceHash, playback.dependencyHash) || clip.dependencyHash !== playback.dependencyHash)
      throw new Error('The particle playback does not match its source.')
    const maxTick = Math.round(simulation.settings.durationSeconds * clip.identity.stepHz)
    const first = sampling === 'held' ? heldParticlePlaybackTick(range.startMs, origin, clip.identity.stepHz)
      : Math.max(0, Math.floor((range.startMs - origin) / step))
    const last = Math.min(maxTick, sampling === 'held'
      ? range.endMs < origin ? -1 : heldParticlePlaybackTick(range.endMs, origin, clip.identity.stepHz)
      : Math.ceil((range.endMs - origin) / step))
    if (last >= first && (clip.firstTick > first || clip.lastTick < last))
      throw new Error('The particle bake does not cover the requested range.')
    return { clip, simulation, origin, step, first, last, maxTick, meters: simulation.settings.metersPerPixel, release: () => lease.release() }
  } catch (error) { lease.release(); throw error }
}
