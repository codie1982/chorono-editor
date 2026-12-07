import { measureJson } from '@/lib/format/json'
import type { ChronoScene } from '@/lib/types'
import { newParticleEmitterLayer, DEFAULT_TRANSFORM } from '@/lib/defaults'
import { newModelLayer } from '../source/modelDefaults'
import type { Model3DData } from '../types'
import { assertParticleSimulationDraft } from '@/lib/particles/simulation/ParticleProgramCompiler'
import type { ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import type { ParticlePlaybackBinding } from '@/lib/particles/playback/ParticlePlaybackClip'
import { assertParticlePlaybackBinding } from '@/lib/particles/simulation/ParticleSceneValidation'
import { assertModelEmitterBindings, type ModelEmitterBindings } from './modelEmitterSource'
import { withParticleSimulation } from '@/lib/particles/simulation/ParticleGraphEditing'

/** Portable 3D world source. SI coordinates are local to the model root,
 * Y-up; root placement is applied once by the renderer. No runtime is stored. */
export interface ModelSimulationSource {
  version: 1
  systems: ModelSimulationSystem[]
}

/** A saved graph and its optional native object/face references. Runtime samples are derived outside this record. */
export interface ModelSimulationSystem {
  id: string
  name: string
  source: ParticleSimulationSource
  emitterBindings?: ModelEmitterBindings
  /** Applied clip identity only. Dense fixed-tick records live in the project asset library. */
  playback?: ParticlePlaybackBinding
}

/** Asset references retained by this model, including stale clips available for explicit inspection. */
export function modelParticlePlaybackAssetIds(data?: Model3DData): string[] {
  return Array.from(new Set(data?.simulation?.systems.flatMap(system => system.playback ? [system.playback.assetId] : [])))
}

/** Stable proxy for the project-model namespace shared by live preview, Bake and Render. An empty namespace supports stand-alone fixtures. */
export function modelSimulationLayerId(namespace: string, id: string): string {
  return namespace ? `${namespace}__${id}` : id
}

/** Validate editable world sources at load/commit; incomplete graphs remain editable. */
export function assertModelSimulation(value: ModelSimulationSource): void {
  measureJson(value, { maxBytes: 8 * 1024 ** 2, maxChars: 8 * 1024 ** 2, maxNodes: 400000 })
  if (!value || Object.keys(value).some(k => !['version', 'systems'].includes(k))) throw new Error('Invalid 3D simulation source')
  if (value.version !== 1 || !Array.isArray(value.systems) || value.systems.length > 8
    || new Set(value.systems.map(s => s.id)).size !== value.systems.length) throw new Error('Invalid 3D simulation systems')
  for (const system of value.systems) {
    if (!system || Object.keys(system).some(k => !['id', 'name', 'source', 'emitterBindings', 'playback'].includes(k)) || !/^[A-Za-z0-9_-]{1,96}$/.test(system.id) || typeof system.name !== 'string' || system.name.length > 128) throw new Error('Invalid 3D system identity')
    assertParticleSimulationDraft(system.source)
    assertModelEmitterBindings(system)
    if (system.playback !== undefined) assertParticlePlaybackBinding(system.playback)
    if (system.source.asset.topology.spatialMode !== 'world3d') throw new Error('3D simulation requires world3d coordinates')
  }
}

/** Explicit runtime-only bridge to the accepted solver/session. It does not
 * add 2D layers to the saved project. Supported native primitives preserve
 * metre dimensions and XYZ degree transforms; planes are infinite colliders.
 * Imported meshes, cone/cylinder and animated geometry are not inferred.
 * Callers memoize this snapshot until the model's source changes. */
export function modelSimulationScene(base: ChronoScene, data: Model3DData, namespace = ''): ChronoScene {
  const bound = new Set(data.simulation?.systems.flatMap(s => s.source.colliders.filter(c => c.enabled).map(c => c.objectId)))
  if (data.animation?.clips.some(clip => clip.tracks.some(track => Array.from(bound).some(id =>
    track.target.includes(`model3d.modeling.objectsById.${id}.`) && !/\.(visible|color)$/.test(track.target)))))
    throw new Error('Animated 3D primitive colliders are not supported by this static world adapter')
  const key = (id: string) => modelSimulationLayerId(namespace, id)
  const proxies = (data.modeling?.objects ?? []).map(object => ({
    ...newModelLayer(key(object.id)), model3d: { ...newModelLayer(key(object.id)).model3d!,
      position: object.position, rotation: object.rotation, scale: object.scale },
  }))
  const systems = (data.simulation?.systems ?? []).map(system => {
    const colliders = system.source.colliders.map(binding => {
      if (!binding.enabled) return { ...binding, objectId: key(binding.objectId) }
      const object = data.modeling?.objects.find(o => o.id === binding.objectId), g = object?.geometry
      if (!g || !['box', 'sphere', 'plane'].includes(g.kind)) throw new Error('Collider requires a supported native primitive')
      const profile: typeof binding.profile = g.kind === 'box' ? 'box3d' : g.kind === 'sphere' ? 'sphere3d' : 'plane3d'
      return { ...binding, objectId: key(binding.objectId), profile, primitive: { center: [0, 0, 0] as const, normal: [0, 1, 0] as const,
        halfExtents: g.kind === 'box' ? [g.width / 2, g.height / 2, g.depth / 2] as const : [1, 1, 1] as const,
        radius: g.kind === 'sphere' ? g.radius : 1 } }
    })
    const layer = withParticleSimulation({ ...newParticleEmitterLayer(), id: key(system.id), name: system.name, transform: { ...DEFAULT_TRANSFORM } },
      { ...system.source, colliders })
    return system.playback ? { ...layer, particleEmitter: { ...layer.particleEmitter!, playback: system.playback } } : layer
  })
  return { ...base, layers: [...systems, ...proxies], timelines: [] }
}
