import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import type { ResourceAllocator } from '@/lib/resources/budget/types'
import type { ChronoScene, Layer } from '@/lib/types'
import { ParticleSurfaceQuery } from '../collision/ParticleSurfaceQuery'
import type { ParticleMeasurement, ParticleRecordingIdentity, ParticleVector } from '../inspection'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import type { ParticleColliderBinding, ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { evaluatedParticleSourceHash } from '../simulation/ParticleSourceIdentity'
import { particleSceneDependencyHash } from './ParticleSceneDependencies'
import { ParticleSceneEnvironment } from './ParticleSceneEnvironment'

export type ParticleGeometryMeasurementTarget = { readonly kind: 'layer' | 'collider'; readonly id: string }

export interface ParticleGeometryMeasurement {
  readonly centerDistanceMeters: number
  readonly clearanceMeters: number
  readonly intersects: boolean
  readonly nearestPoint: ParticleVector
}

/** Eligible query-only objects have an actual outline, supported image quad
 * or prepared mesh geometry. Unconvertible open/degenerate or live-skinned
 * inputs produce the same explicit profile diagnostics as the scene adapter. */
export function isParticleGeometryMeasurementLayer(layer: Layer): boolean {
  return (layer.type === 'shape' || layer.type === 'image') ? !!layer.size
    : layer.type === 'spline' ? !!layer.spline
    : layer.type === 'path' ? !!layer.path && layer.pathRole !== 'motion'
    : layer.type === 'mesh2d' ? !!layer.mesh2d
    : layer.type === 'text' && !!layer.text
}

/** Resolve the authored graph for ordinary emitters and thin occurrences.
 * Inspector queries never replace the occurrence's transform or ID. */
export function particleMeasurementSource(scene: ChronoScene, layerId: string): ParticleSimulationSource | undefined {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer) return
  return (layer.instanceOf ? resolveInstanceLayer(layer, scene.layers) : layer)?.particleEmitter?.simulation
}

/**
 * Open an independently owned, one-target geometric inspection probe for the
 * shown 2D recording identity. Geometry uses the established world-SI
 * contours and hierarchy. A historical frame may only use a collider whose
 * current authored dependencies match the recorded hash. Query-only layer
 * geometry is read from the current scene on a live tick and cannot enter the
 * solver graph. Async preparation shares existing leases and respects abort.
 *
 * Clearance is φ minus radius minus half the authored collider thickness.
 * Intersection uses the solver's 1 nm geometric tolerance with zero skin.
 * Captured swept hits remain separate from this instantaneous calculation.
 */
export async function openParticleGeometryMeasurement(scene: ChronoScene, layerId: string,
  identity: ParticleRecordingIdentity, target: ParticleGeometryMeasurementTarget, recorded: boolean,
  budget: ResourceAllocator, signal?: AbortSignal) {
  const source = particleMeasurementSource(scene, layerId)
  if (!source || identity.spatialMode !== 'plane2d') throw new Error('Geometry measurement requires a 2D particle source.')
  if (recorded && target.kind === 'layer') throw new Error('Scene-object geometry is available in live view. Choose a recorded collider binding for this frame.')
  const program = new ParticleProgramCompiler().compile(source)
  if (evaluatedParticleSourceHash(program.sourceHash, particleSceneDependencyHash(scene, program.source, layerId)) !== identity.sourceHash)
    throw new Error('The scene has changed since this frame. Geometry measurements require matching source geometry.')
  const binding: ParticleColliderBinding | undefined = target.kind === 'collider'
    ? program.source.colliders.find(item => item.id === target.id && item.enabled)
    : { id: 'inspection-layer', objectId: target.id, enabled: true, profile: 'outline2d', thicknessMeters: 0 }
  if (!binding || binding.profile.endsWith('3d')) throw new Error('The selected 2D measurement target is unavailable.')
  const asset = program.source.asset
  const environment = new ParticleSceneEnvironment(scene, layerId, { ...program.source, colliders: [binding],
    asset: { ...asset, topology: { ...asset.topology, nodes: [], links: [] }, parameters: {}, positions: {} },
  }, budget, undefined, target.kind)
  try {
    await environment.prepare(signal)
    if (signal?.aborted) throw new Error('Particle geometry measurement cancelled.')
  } catch (error) { environment.dispose(); throw error }
  const surface = new ParticleSurfaceQuery()
  return {
    /** Sample the chosen exact tick and particle. The caller retains no dense
     * geometry and releases the probe on scene, target or recording changes. */
    measure(particle: ParticleMeasurement, timeSeconds: number): ParticleGeometryMeasurement {
      if (particle.systemInstanceId !== identity.systemInstanceId || particle.generation !== identity.generation)
        throw new Error('The particle belongs to a different recording.')
      const [motion] = environment.colliders(timeSeconds, timeSeconds)
      const nearest = surface.sample(motion, particle.position, 0)
      const clearanceMeters = nearest.distance - particle.radiusMeters - motion.thicknessMeters / 2
      return { centerDistanceMeters: Math.abs(nearest.distance), clearanceMeters,
        intersects: clearanceMeters <= 1e-9, nearestPoint: nearest.point }
    },
    release() { environment.dispose() },
  }
}
