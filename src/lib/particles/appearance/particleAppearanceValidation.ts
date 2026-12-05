import { MAX_PARTICLE_DISPLAY_LIMIT, type ParticleRenderingConfig } from '../types/ParticleRenderingTypes'

/** Validate optional portable controls from source/JSON. Broken references remain editable and
 * receive diagnostics when resolved for drawing; the old analytical schema has no new required fields. */
export function assertParticleAppearanceFields(rendering: ParticleRenderingConfig | undefined): void {
  const limits = rendering?.displayLimits
  if (limits !== undefined && (!limits || Object.keys(limits).some(key => key !== 'viewport' && key !== 'final')
    || ![limits.viewport, limits.final].every(value => Number.isInteger(value) && value >= 0 && value <= MAX_PARTICLE_DISPLAY_LIMIT))) {
    throw new Error(`Particle display limits must be integers from 0 to ${MAX_PARTICLE_DISPLAY_LIMIT}.`)
  }
  const prototype = rendering?.prototype
  if (prototype === undefined) return
  if (prototype?.kind === 'primitive' && Object.keys(prototype).length === 1) return
  const id = prototype?.kind === 'sceneLayer' ? prototype.layerId : prototype?.kind === 'image' ? prototype.assetId : undefined
  if (typeof id === 'string' && id.length > 0 && id.length <= 256 && Object.keys(prototype).length === 2) return
  throw new Error('Invalid particle appearance prototype.')
}
