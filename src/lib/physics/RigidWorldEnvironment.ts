import { DEFAULT_TRANSFORM } from '@/lib/defaults'
import type { ChronoScene, Layer } from '@/lib/types'
import type { RigidBodyAuthoring, RigidBakeEnvironment } from '@/lib/types/physics'
import { resolveSceneEnvironment2D } from '@/lib/simulation/SceneEnvironment2D'
import { DEFAULT_RIGID_BODY_MATERIAL, getRigidBodyCollider } from './RigidBodyLayerCompiler'

/**
 * Adapts explicitly linked composition helpers to the existing rigid snapshot
 * compiler. Rectangle helpers get private, unrendered stand-in layers. Linked
 * artwork uses its regular collider geometry. The returned scene is a borrowed
 * source view for compilation only. No virtual layer or key is published.
 */
export function prepareRigidWorldEnvironment(scene: ChronoScene, bodies: readonly RigidBodyAuthoring[],
  helperIds: readonly string[], pixelsPerMeter: number): {
    scene: ChronoScene
    bodies: readonly RigidBodyAuthoring[]
    environment?: RigidBakeEnvironment
  } {
  if (!helperIds.length) return { scene, bodies }
  const resolved = resolveSceneEnvironment2D(scene, helperIds.map(id => ({ id })), 1 / pixelsPerMeter)
  const virtualLayers: Layer[] = []
  const colliderBodies: RigidBodyAuthoring[] = []
  const layers = new Map(scene.layers.map(layer => [layer.id, layer]))
  const used = new Set(bodies.map(body => body.layerId))
  for (const shape of resolved.colliders) {
    let layer: Layer
    if (shape.source === 'layer') {
      const source = layers.get(shape.layerId)
      if (!source) throw new Error(`Collider source is missing: ${shape.layerId}`)
      layer = source
    } else {
      const id = `physics-helper:${shape.id}`
      if (layers.has(id)) throw new Error(`A scene layer conflicts with Physics Helper identity: ${shape.id}`)
      const { min, max } = shape.boundsPx
      layer = { id, name: shape.kind === 'ground' ? 'Ground' : 'Collider', type: 'shape', shape: 'rect',
        size: { width: max.x - min.x, height: max.y - min.y }, opacity: 1,
        transform: { ...DEFAULT_TRANSFORM, x: min.x, y: min.y, anchorX: 0, anchorY: 0 } }
      virtualLayers.push(layer)
    }
    if (used.has(layer.id)) {
      throw new Error(`Collider ${shape.id} refers to a layer already included in this Physics Scene.`)
    }
    const collider = getRigidBodyCollider(layer)
    if (!collider) throw new Error(`Unsupported collider geometry for Physics Helper ${shape.id}.`)
    used.add(layer.id)
    colliderBodies.push({
      layerId: layer.id, motionType: 'static', collider, contactMaterial: 'authored', material: { ...DEFAULT_RIGID_BODY_MATERIAL },
      initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0,
    })
  }
  return {
    scene: virtualLayers.length ? { ...scene, layers: [...scene.layers, ...virtualLayers] } : scene,
    bodies: [...bodies, ...colliderBodies],
    environment: { helperIds: [...helperIds], colliderLayerIds: colliderBodies.map(body => body.layerId),
      accelerations: resolved.accelerations },
  }
}

/** Validates an applied recipe's environment payload without resolving live
 * helpers. Simulation may replay authored results after helpers are removed.
 * The scene/source verifier handles live eligibility separately.
 */
export function assertRigidBakeEnvironment(value: unknown): asserts value is RigidBakeEnvironment {
  if (!value || typeof value !== 'object') throw new Error('Invalid rigid bake environment.')
  const environment = value as Partial<RigidBakeEnvironment>
  if (!validUniqueIds(environment.helperIds) || !validUniqueIds(environment.colliderLayerIds)
      || !Array.isArray(environment.accelerations) || environment.accelerations.length > 256) {
    throw new Error('Invalid rigid bake environment references.')
  }
  const known = new Set(environment.helperIds)
  const fields = new Set<string>()
  for (const field of environment.accelerations) {
    if (!field || !known.has(field.id) || fields.has(field.id) || !['gravity', 'wind'].includes(field.kind)
        || !field.originMeters || !field.acceleration || ![field.originMeters.x, field.originMeters.y,
          field.acceleration.x, field.acceleration.y].every(Number.isFinite)
        || field.radiusMeters !== undefined && (!Number.isFinite(field.radiusMeters) || field.radiusMeters <= 0)) {
      throw new Error('Invalid rigid bake acceleration field.')
    }
    fields.add(field.id)
  }
}

/** Enforces the editor's existing limit of 256 uniquely referenced helpers. */
function validUniqueIds(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length <= 256
    && value.every(id => typeof id === 'string' && id.length > 0 && id.length <= 256)
    && new Set(value).size === value.length
}
