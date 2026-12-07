import type { ParticleNodeParameters } from './ParticleSimulationSource'

/** Resolve the inclusive lifetime range in seconds, for both literal program
 * validation and sampled tick input. Missing endpoints use the original
 * lifetime, so loading old graphs leaves the compiled source hash intact. */
export function particleLifetimeRange(parameters: ParticleNodeParameters, nodeId: string): readonly [number, number] {
  const minimum = parameters.lifetimeMinSeconds ?? parameters.lifetimeSeconds
  const maximum = parameters.lifetimeMaxSeconds ?? parameters.lifetimeSeconds
  if (minimum === undefined || maximum === undefined || !Number.isFinite(minimum) || !Number.isFinite(maximum)
    || minimum <= 0 || minimum > maximum)
    throw new Error(`Particle node ${nodeId}: lifetime range must be positive and ordered`)
  return [minimum, maximum]
}
