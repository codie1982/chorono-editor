import { assetSourcePool } from '@/lib/asset/sources'
import type { ParticleMeasurementFrame } from '@/lib/particles/inspection'
import { particlePlaybackAssetService } from '@/lib/particles/playback/ParticlePlaybackAssetService'
import { heldParticlePlaybackTick, type ParticlePlaybackClip } from '@/lib/particles/playback/ParticlePlaybackClip'
import { evaluatedParticleSourceHash } from '@/lib/particles/simulation/ParticleSourceIdentity'
import type { ResourceLease } from '@/lib/resources/residency'
import type { ChronoScene } from '@/lib/types'
import { createModelParticleBake } from '../simulation/modelParticleBake'
import type { Model3DData } from '../types'

interface RenderSchedule {
  readonly startMs: number
  readonly fps: number
  readonly frameCount: number
}

export interface ModelParticleRenderCapture {
  framesAt(timeMs: number): readonly ParticleMeasurementFrame[]
  release(): void
}

interface PinnedClip {
  readonly name: string
  readonly generationId: string
  readonly originMs: number
  readonly lease: ResourceLease<ParticlePlaybackClip>
}

/**
 * Pin the accepted particle generations before starting a render job. Portable
 * clips carry model-local XYZ metres and exact fixed ticks. An output frame at a
 * fractional tick reads the preceding complete tick, matching viewport playback.
 * Active unbaked, stale or missing clips fail before any output upload, and an
 * explicitly disabled binding contributes no geometry. Neither capture nor a
 * failed read can evaluate the solver. The caller releases once the job's final
 * source frame is uploaded, including on cancellation or render preparation failure.
 */
export async function prepareModelParticleRenderCapture(scene: ChronoScene, data: Model3DData, ownerId: string,
  schedule: RenderSchedule, signal?: AbortSignal): Promise<ModelParticleRenderCapture> {
  const { startMs, fps, frameCount } = schedule
  if (!Number.isFinite(startMs) || startMs < 0 || !Number.isFinite(fps) || fps <= 0 || !Number.isSafeInteger(frameCount) || frameCount < 1) {
    throw new Error('Invalid particle render frame schedule.')
  }
  const endMs = startMs + (frameCount - 1) * 1000 / fps
  if (!Number.isFinite(endMs)) throw new Error('Invalid particle render frame schedule.')
  signal?.throwIfAborted()

  const inputs = (data.simulation?.systems ?? []).filter(system => system.playback?.enabled !== false).map(system => {
    const binding = system.playback
    if (!binding) throw new Error(`Bake and apply the 3D particle system “${system.name}” before rendering.`)
    const asset = scene.assets.find(candidate => candidate.id === binding.assetId && candidate.type === 'particlePlayback')
    if (!asset) throw new Error(`Applied 3D particle asset for “${system.name}” is missing.`)
    const { recipe, layer } = createModelParticleBake(scene, data, ownerId, system.id)
    if (recipe.sourceHash !== binding.sourceHash || recipe.dependencyHash !== binding.dependencyHash ||
        recipe.parameterTimelineHash !== binding.parameterTimelineHash) {
      throw new Error(`Applied 3D particle generation “${binding.generationId}” for “${system.name}” is stale. Bake the current source.`)
    }
    return { asset, binding, layer, system }
  })
  const sourceLease = assetSourcePool.retainUrls(inputs.map(input => input.asset.url))
  const clips: PinnedClip[] = []
  let released = false
  const release = () => {
    if (released) return
    released = true
    for (const { lease } of clips) lease.release()
    clips.length = 0
  }
  try {
    for (const { asset, binding, layer, system } of inputs) {
      const lease = await particlePlaybackAssetService.acquire(asset, { signal })
      const clip = lease.value
      const input = { name: system.name, generationId: binding.generationId, originMs: clip.identity.originTimeMs ?? layer.startMs ?? 0, lease }
      clips.push(input)
      signal?.throwIfAborted()
      if (clip.identity.spatialMode !== 'world3d' || clip.identity.stepHz !== system.source.settings.stepHz ||
          clip.identity.generation !== system.source.instance.generation || clip.identity.seed !== system.source.instance.seed ||
          clip.identity.systemInstanceId !== JSON.stringify([system.source.instance.id, layer.id]) ||
          clip.identity.sourceHash !== evaluatedParticleSourceHash(binding.sourceHash, binding.dependencyHash) || clip.dependencyHash !== binding.dependencyHash) {
        throw new Error(`Applied 3D particle generation “${binding.generationId}” does not match “${system.name}”.`)
      }
      requireTick(input, startMs)
      requireTick(input, endMs)
    }
    return {
      framesAt(timeMs) {
        signal?.throwIfAborted()
        if (released) throw new Error('Particle render capture has been released.')
        const frameIndex = (timeMs - startMs) * fps / 1000
        const index = Math.round(frameIndex)
        if (!Number.isFinite(frameIndex) || index < 0 || index >= frameCount || Math.abs(index - frameIndex) > 1e-7) {
          throw new Error('Requested time is outside the particle render frame schedule.')
        }
        return clips.map(input => {
          const frame = input.lease.value.frame(requireTick(input, timeMs))
          if (!frame) throw new Error(`Applied 3D particle generation “${input.generationId}” has a missing recorded tick.`)
          return frame
        })
      },
      release,
    }
  } catch (error) {
    release()
    throw error
  } finally {
    sourceLease.release()
  }
}

/** Resolve a time inside one immutable clip without clamping or inventing samples. */
function requireTick(input: PinnedClip, timeMs: number): number {
  const clip = input.lease.value
  const tick = heldParticlePlaybackTick(timeMs, input.originMs, clip.identity.stepHz)
  if (timeMs < input.originMs || tick < clip.firstTick || tick > clip.lastTick) {
    throw new Error(`Applied 3D particle generation “${input.generationId}” for “${input.name}” has no sample at ${timeMs} ms.`)
  }
  return tick
}
