import type { AnimatableValue, ChronoScene } from '../../types'
import { isParticleParameterKeyValue, particleParameterAddress, particleParameterChannel } from '../../particles/simulation/ParticleParameterChannels'
import { parseTrackTarget } from '../TrackTargetParser'

/** Validate additions and value edits for a registered Particle Graph channel.
 * Dormant keys remain available for navigation and deletion. Structural and
 * missing fields are guarded by the Timeline property scope. */
export function assertParticleParameterKey(scene: ChronoScene, target: string, value: AnimatableValue): void {
  const address = parseTrackTarget(target)
  if (address?.entityType !== 'layer' || !particleParameterAddress(address.propertyPath)) return
  const layer = scene.layers.find(item => item.id === address.entityId)
  const channel = layer && particleParameterChannel(layer, address.propertyPath)
  if (!channel?.active) throw new Error('The particle channel is inactive or driven by its graph.')
  if (!isParticleParameterKeyValue(channel, value)) throw new Error(`${channel.label} is outside its supported numeric range.`)
}
