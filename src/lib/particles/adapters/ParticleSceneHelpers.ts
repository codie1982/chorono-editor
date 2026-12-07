import type { ChronoScene } from '@/lib/types'
import type { PhysicsHelperKind } from '@/lib/geometry/guides/ViewportMeasurement'
import { resolveSceneEnvironment2D, type SceneEnvironment2D } from '@/lib/simulation/SceneEnvironment2D'
import type { ParticleColliderBinding, ParticleSimulationSource } from '../simulation/ParticleSimulationSource'

/** Resolve only enabled colliders and the graph's explicit field references.
 * Validate every typed reference even when two nodes use the same helper. */
export function resolveParticleSceneHelpers(scene: ChronoScene, source: ParticleSimulationSource): SceneEnvironment2D {
  const requests = new Map<string, readonly PhysicsHelperKind[]>()
  const add = (id: string, kinds: readonly PhysicsHelperKind[]) => {
    const previous = requests.get(id)
    requests.set(id, previous ? kinds.filter(kind => previous.includes(kind)) : kinds)
  }
  for (const collider of source.colliders) if (collider.enabled && collider.sourceKind === 'helper') add(collider.objectId, ['ground', 'collider'])
  for (const node of source.asset.topology.nodes) {
    const id = source.asset.parameters[node.id]?.helperId
    if (id && (node.kind === 'field.gravity' || node.kind === 'field.wind')) add(id, [node.kind === 'field.gravity' ? 'gravity' : 'wind'])
  }
  return resolveSceneEnvironment2D(scene, Array.from(requests, ([id, kinds]) => ({ id, kinds })), source.settings.metersPerPixel)
}

/** Positional rectangles have no geometry-layer dependency. */
export function particleColliderLayerId(binding: ParticleColliderBinding, environment: SceneEnvironment2D): string | undefined {
  if (binding.sourceKind !== 'helper') return binding.objectId
  const helper = environment.colliders.find(collider => collider.id === binding.objectId)
  return helper?.source === 'layer' ? helper.layerId : undefined
}
