import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import type { ParticleGraphNode } from '@/lib/particles/graph'
import type { ParticleEmissionPlacement } from '@/lib/particles/simulation/ParticleRuntimeTypes'
import { editParticleGraph, type ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import type { Model3DData } from '../types'
import { resolvePrimitiveReference } from '../modeling/poly/primitiveReference'
import { emitterOrigin, emitterVolumeOutline, modelEmitterGeometry, type EmitterOutline, type EmitterPoint } from './modelEmitterGeometry'
import type { ModelSimulationSystem } from './modelSimulation'

export type ModelEmitterBinding =
  | { readonly kind: 'object' | 'volume'; readonly objectId: string }
  | { readonly kind: 'surface'; readonly objectId: string; readonly faceId: string }
export type ModelEmitterBindings = Readonly<Record<string, ModelEmitterBinding>>
export type ModelEmitterMode = 'point' | ModelEmitterBinding['kind']

const add = (a: EmitterPoint, b: EmitterPoint): EmitterPoint => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const subtract = (a: EmitterPoint, b: EmitterPoint): EmitterPoint => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/** The two native authorable birth nodes use the same emitter position and placement contract. */
export function isModelEmitterNode(node: ParticleGraphNode | undefined): node is ParticleGraphNode {
  return node?.kind === 'source.emitRate' || node?.kind === 'source.emitBurst'
}

/** Validate optional native bindings without requiring their external targets to exist in an editable draft. */
export function assertModelEmitterBindings(system: ModelSimulationSystem): void {
  if (system.emitterBindings === undefined) return
  if (!system.emitterBindings || typeof system.emitterBindings !== 'object' || Array.isArray(system.emitterBindings)) throw new Error('Invalid 3D emitter bindings.')
  for (const [nodeId, binding] of Object.entries(system.emitterBindings)) {
    if (!isModelEmitterNode(system.source.asset.topology.nodes.find(node => node.id === nodeId))
      || !binding || !['object', 'surface', 'volume'].includes(binding.kind)
      || typeof binding.objectId !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(binding.objectId)
      || Object.keys(binding).some(key => !['kind', 'objectId', ...(binding.kind === 'surface' ? ['faceId'] : [])].includes(key))
      || binding.kind === 'surface' && (typeof binding.faceId !== 'string' || binding.faceId.length < 1 || binding.faceId.length > 160)) {
      throw new Error('Invalid native emitter source binding.')
    }
  }
}

/** Resolve the current native source or surface attachment. Deletion leaves a repairable draft with an explicit error. */
function resolve(data: Model3DData, binding: ModelEmitterBinding) {
  const object = data.modeling?.objects.find(object => object.id === binding.objectId)
  if (!object) throw new Error('The emitter source object is missing. Pick a new source.')
  return { object, geometry: modelEmitterGeometry(resolvePrimitiveReference(object, data.modeling!.objects), binding) }
}

/** Describe one authoring marker. Bound node positions are offsets from the source in scene axes.
 * The viewport and node Inspector read the same resolved XYZ in scene metres. */
export function modelEmitterView(data: Model3DData, system: ModelSimulationSystem, nodeId: string, guides = false): {
  mode: ModelEmitterMode; center: EmitterPoint; outline: EmitterOutline; binding?: ModelEmitterBinding; name?: string; error?: string
} {
  const p = system.source.asset.parameters[nodeId]
  const offset = p?.position?.length === 3 ? p.position : emitterOrigin
  const binding = system.emitterBindings?.[nodeId]
  if (binding) {
    try {
      const { object, geometry } = resolve(data, binding)
      return { mode: binding.kind, center: add(geometry.center, offset), binding, name: object.name,
        outline: guides ? geometry.outline().map(line => line.map(point => add(point, offset))) : [] }
    } catch (error) {
      return { mode: binding.kind, center: offset, outline: [], binding, error: error instanceof Error ? error.message : String(error) }
    }
  }
  const shape = p?.shape
  if (shape === 'sphere' || shape === 'box') {
    const extent = p.extent?.length === 3 ? p.extent : [1, 1, 1] as const
    return { mode: 'volume', center: offset, outline: guides ? emitterVolumeOutline(shape, extent, p.radius ?? .5).map(line => line.map(point => add(point, offset))) : [] }
  }
  return { mode: 'point', center: offset, outline: [] }
}

/** Capture only the native geometry affecting bound births. Editing the target
 * invalidates the same solver session and capture identity. Missing or animated
 * targets report an error through the normal session failure path. */
export function modelEmitterPlacement(data: Model3DData, system: ModelSimulationSystem): ParticleEmissionPlacement | undefined {
  const bindings = Object.entries(system.emitterBindings ?? {})
  if (!bindings.length) return undefined
  const sources = bindings.map(([nodeId, binding]) => {
    const object = data.modeling?.objects.find(item => item.id === binding.objectId)
    const animated = data.animation?.clips.some(clip => clip.tracks.some(track =>
      track.target.includes(`model3d.modeling.objectsById.${binding.objectId}.`) && !/\.(visible|color)$/.test(track.target))) ?? false
    try {
      if (animated) throw new Error('Emitter attachments use static native objects. Choose a static source.')
      if (!object) throw new Error('The emitter source object is missing. Pick a new source.')
      return { nodeId, binding, object, animated, geometry: modelEmitterGeometry(resolvePrimitiveReference(object, data.modeling!.objects), binding) }
    } catch (error) { return { nodeId, binding, object, animated, error: error instanceof Error ? error.message : String(error) } }
  })
  const byId = new Map(sources.map(source => [source.nodeId, source]))
  const signature = hashCanonicalRecords('model-emitter-placement-v1', sources.map(({ nodeId, binding, object, animated, geometry, error }) =>
    canonicalJson({ nodeId, binding, animated, position: object?.position, rotation: object?.rotation,
      scale: object?.scale, shape: object?.geometry, outline: geometry?.outline(), error })).sort())
  return {
    signature,
    error: sources.find(source => source.error)?.error,
    sample(nodeId, u, v, w) {
      const source = byId.get(nodeId)
      if (source?.error) throw new Error(source.error)
      return source?.geometry?.sample(u, v, w)
    },
  }
}

/** Rewrite exactly one current system in the model draft. IDs and unrelated source objects remain owned by their existing systems. */
export function changeModelParticleSystem(data: Model3DData, systemId: string, update: (system: ModelSimulationSystem) => ModelSimulationSystem): Model3DData {
  const simulation = data.simulation
  if (!simulation?.systems.some(system => system.id === systemId)) throw new Error('Select a 3D particle system first.')
  return { ...data, simulation: { ...simulation, systems: simulation.systems.map(system => system.id === systemId ? update(system) : system) } }
}

/** Move a marker to an explicit scene XYZ. A bound node stores the equivalent source-relative offset. */
export function moveModelEmitter(data: Model3DData, systemId: string, nodeId: string, center: EmitterPoint): Model3DData {
  return changeModelParticleSystem(data, systemId, system => {
    const binding = system.emitterBindings?.[nodeId]
    const position = binding ? subtract(center, resolve(data, binding).geometry.center) : center
    return { ...system, source: editParticleGraph(system.source, { kind: 'parameters', nodeId, patch: { position } }) }
  })
}

/** Bind at the picked target's origin, or keep the visible point when converting to a free point or volume. */
export function changeModelEmitterSource(
  data: Model3DData, systemId: string, nodeId: string, placement: ModelEmitterBinding | 'point' | 'volume', center?: EmitterPoint,
): Model3DData {
  return changeModelParticleSystem(data, systemId, system => {
    const current = modelEmitterView(data, system, nodeId)
    const emitterBindings = { ...system.emitterBindings }
    delete emitterBindings[nodeId]
    const bound = typeof placement !== 'string'
    if (bound) { resolve(data, placement); emitterBindings[nodeId] = placement }
    const oldShape = system.source.asset.parameters[nodeId]?.shape
    const source = editParticleGraph(system.source, { kind: 'parameters', nodeId,
      patch: { position: bound ? emitterOrigin : center ?? current.center, shape: placement === 'volume' ? (oldShape === 'sphere' ? 'sphere' : 'box') : 'point' } })
    return { ...system, source, emitterBindings: Object.keys(emitterBindings).length ? emitterBindings : undefined }
  })
}

/** Keep native source bindings with their birth node during copy/paste, and drop bindings with removed nodes. */
export function editModelParticleSystemGraph(system: ModelSimulationSystem, operation: ParticleGraphEdit, copied?: ModelEmitterBindings): ModelSimulationSystem {
  const source = editParticleGraph(system.source, operation)
  if (!['remove', 'copy', 'paste'].includes(operation.kind)) return { ...system, source }
  const emitterBindings = { ...system.emitterBindings }
  if (operation.kind === 'remove') for (const id of operation.ids) delete emitterBindings[id]
  if (operation.kind === 'copy' || operation.kind === 'paste') {
    const origin = operation.kind === 'copy' ? system.emitterBindings : copied
    for (const id of operation.ids) {
      const binding = origin?.[id]
      if (binding && operation.idMap[id]) emitterBindings[operation.idMap[id]] = binding
    }
  }
  return { ...system, source, emitterBindings: Object.keys(emitterBindings).length ? emitterBindings : undefined }
}
