import type { Asset } from '@/lib/types'
import type { Model3DData } from '../types'

/** Check the source descriptor of a particle clip introduced by a model draft.
 * The bounded playback reader verifies the binary when it is acquired. */
export function isModelParticlePlaybackAsset(asset: Asset): boolean {
  return asset.type === 'particlePlayback' && typeof asset.url === 'string'
    && (asset.url.startsWith('data:application/x-chorono-particle-playback;base64,')
      || asset.url.startsWith('blob:') && asset.runtime?.objectUrl === asset.url)
}

/** Copy the editable simulation to a different model owner without its
 * applied generations. Clip provenance includes the original owner's ID. */
export function withoutModelParticlePlayback(data: Model3DData): Model3DData {
  const simulation = data.simulation
  if (!simulation?.systems.some(system => system.playback)) return data
  const systems = simulation.systems.map(({ playback: _playback, ...system }) => system)
  return { ...data, simulation: { ...simulation, systems } }
}
