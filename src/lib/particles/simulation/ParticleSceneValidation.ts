import type { ChronoScene } from '@/lib/types'
import { assertParticleSimulationDraft } from './ParticleProgramCompiler'
import type { ParticlePlaybackBinding } from '../playback/ParticlePlaybackClip'
import { assertParticleAppearanceFields } from '../appearance/particleAppearanceValidation'

/** Validate only the explicit new profile, preserving legacy analytical data interpretation. Draft execution is deliberately not required for save/load/Undo. */
export function assertParticleSceneSources(scene: ChronoScene): void {
  for (const layer of scene.layers) {
    const config = layer.particleEmitter
    if (!config) continue
    assertParticleAppearanceFields(config.rendering)
    if (config.simulation) assertParticleSimulationDraft(config.simulation)
    if (config.mode === 'simulation' && !config.simulation && !layer.instanceOf) throw new Error(`Particle ${layer.id}: simulation source is missing`)
    if (config.playback) assertParticlePlaybackBinding(config.playback)
  }
}

/** Serialized accepted generation is metadata only; dense clip bytes stay in a typed asset. */
export function assertParticlePlaybackBinding(value: unknown): asserts value is ParticlePlaybackBinding {
  const binding = value as ParticlePlaybackBinding
  if (!binding || binding.version !== 1 || typeof binding.enabled !== 'boolean'
    || Object.keys(binding).some(key => !['version', 'enabled', 'assetId', 'generationId', 'sourceHash', 'dependencyHash', 'parameterTimelineHash'].includes(key))
    || binding.parameterTimelineHash !== undefined && (typeof binding.parameterTimelineHash !== 'string'
      || !binding.parameterTimelineHash || binding.parameterTimelineHash.length > 256)
    || !['assetId', 'generationId', 'sourceHash', 'dependencyHash'].every(key => typeof binding[key as keyof ParticlePlaybackBinding] === 'string'
      && String(binding[key as keyof ParticlePlaybackBinding]).length > 0 && String(binding[key as keyof ParticlePlaybackBinding]).length <= 256)) throw new Error('Invalid particle playback binding')
}
