import { spatialScale } from '@/lib/geometry/math/spatialVector'
import type { ParticleSimulationEnvironment } from '../simulation/ParticleRuntimeTypes'
import type { ParticleColliderMotion } from '../collision/ParticleCollider'

/** Explicit identity basis isolates SI solver mathematics from independently tested scene adapters. */
export function identityParticleEnvironment(motions: readonly ParticleColliderMotion[] = []): ParticleSimulationEnvironment {
  return { dependencyHash: 'fixture', toWorld: value => spatialScale(value, 1), toLocal: value => spatialScale(value, 1),
    localVelocity: (_position, value) => spatialScale(value, 1), worldVelocity: (_position, value) => spatialScale(value, 1),
    sampleLayer: () => { throw new Error('No fixture surface source') }, colliders: () => motions }
}
