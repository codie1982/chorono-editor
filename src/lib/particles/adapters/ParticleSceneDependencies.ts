import { assertParticleKinematicProfile } from './ParticleKinematicProfile'
import type { ChronoScene, Layer } from '@/lib/types'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { fontCatalog } from '@/lib/asset/fonts/FontCatalog'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import { particleColliderLayerId, resolveParticleSceneHelpers } from './ParticleSceneHelpers'
import { particleEmissionInputs, particleGeometrySourceIds } from './ParticleRecordedSources'
import { particleParameterTimelineHash, particleParameterTimelines } from './ParticleParameterSampling'
import { particleWireInputs } from './ParticleWireInputs'
import { particleParameterChannelsForSource } from '../simulation/ParticleParameterChannels'

/** Geometry/time paths that can change physical input; paint and visibility do not. */
const physicalPath = /^(transform\.|size\.|shape|style\.cornerRadius|path\.|spline\.|mesh2d\.|model3d\.(position|rotation|scale|content\.turntable)|text\.)/

/** Resolve explicit geometry bindings and their dependencies without mutating
 * the scene. Reject live Skin on a bound Mesh2D before generating or hashing
 * rest-pose physics, including when the geometry comes from an instance. */
export function particleSceneReadSet(scene: ChronoScene, source: ParticleSimulationSource, emitterId: string, collidersOnly = false,
  environment = resolveParticleSceneHelpers(scene, source)): readonly Layer[] {
  const ids = new Set([...source.colliders.filter(collider => collider.enabled).flatMap(collider => {
    const id = particleColliderLayerId(collider, environment)
    return id ? [id] : []
  }),
    ...(collidersOnly ? [] : particleGeometrySourceIds(source))])
  const layers = new Map(scene.layers.map(layer => [layer.id, layer]))
  ids.forEach(id => {
    const layer = layers.get(id)
    if (layer && resolveInstanceLayer(layer, scene.layers, 0, layers)?.mesh2d?.skin)
      throw new Error(`Particle input ${id}: live Mesh2D Skin is outside the reference geometry profile. Use an unskinned mesh or an evaluated Mesh2D deformation clip.`)
  })
  if (!collidersOnly) ids.add(emitterId)
  for (const id of Array.from(ids)) {
    const pending = [id], visited = new Set<string>()
    while (pending.length) {
      const current = pending.pop()!
      if (visited.has(current)) continue
      visited.add(current)
      const layer = layers.get(current)
      if (!layer) throw new Error(`Particle source object is missing: ${current}`)
      ids.add(current)
      for (const reference of [layer.parentId, layer.instanceOf, layer.booleanResultFor, ...(layer.booleanOperation?.inputs.map(input => input.layerId) ?? [])]) if (reference) pending.push(reference)
    }
  }
  return Array.from(ids).sort().map(id => layers.get(id)!)
}

/**
 * Hash the immutable physics read set for stale checks. Unrelated layers,
 * layout, paint and render visibility are excluded. This reference adapter
 * supports authored timeline/controller motion. A single-tick measurement does
 * not require the trajectory to satisfy the sweep profile between ticks.
 * Geometric live drivers require baked keys. Admitted particle-node Wires
 * contribute their authored values, formulas and source tracks to the hash.
 */
export function particleSceneDependencyHash(scene: ChronoScene, source: ParticleSimulationSource, emitterId: string, emissionSignature?: string,
  geometryProfile: 'sweep' | 'instantaneous' = 'sweep',
  parameterTimelineHash: string | null | undefined = particleParameterTimelineHash(particleParameterTimelines(scene, source, emitterId))): string {
  const environment = resolveParticleSceneHelpers(scene, source)
  if (geometryProfile === 'sweep') assertParticleKinematicProfile(scene, source, new Set(particleSceneReadSet(scene, source, emitterId, true, environment).map(layer => layer.id)))
  const layers = particleSceneReadSet(scene, source, emitterId, false, environment), ids = new Set(layers.map(layer => layer.id))
  const parameterPaths = new Set(particleParameterChannelsForSource(source).filter(channel => channel.active).map(channel => channel.path))
  const isPhysicalInput = (id: string, path: string) => physicalPath.test(path) || id === emitterId && parameterPaths.has(path)
  for (const layer of layers) {
    if (layer.pivotLink2d || layer.twoBoneIK2d || Object.keys(layer.propertyExpressions?.fields ?? {}).some(path => isPhysicalInput(layer.id, path))
      || Object.keys(layer.paramBindings ?? {}).some(path => isPhysicalInput(layer.id, path))) throw new Error(`Particle input ${layer.id}: bake live rig/expression/parameter drivers to timeline keys first`)
  }
  if (scene.bindings.some(b => b.target.layerId && ids.has(b.target.layerId) && isPhysicalInput(b.target.layerId, b.target.property ?? ''))
    || scene.parameterWires?.some(w => w.enabled && w.target.layerId && ids.has(w.target.layerId) && physicalPath.test(w.target.propertyPath))) throw new Error('Particle reference inputs require baked keyframe drivers for live bindings/wires')
  const records = layers.map(layer => ({ id: layer.id, type: layer.type, parentId: layer.parentId, instanceOf: layer.instanceOf,
    startMs: layer.startMs, transform: layer.transform, size: layer.size, shape: layer.shape, shapeKind: layer.shapeKind, shapeParams: layer.shapeParams,
    cornerRadius: layer.style?.cornerRadius, spline: layer.spline, path: layer.path, mesh2d: layer.mesh2d, text: layer.text && {
      value: layer.text.value, fontSize: layer.text.fontSize, fontFamily: layer.text.fontFamily, fontWeight: layer.text.fontWeight,
      fontStyle: layer.text.fontStyle, direction: layer.text.direction, letterSpacing: layer.text.letterSpacing, lineHeight: layer.text.lineHeight, textAlign: layer.text.textAlign, uppercase: layer.text.uppercase },
    booleanOperation: layer.booleanOperation, booleanResultFor: layer.booleanResultFor, modifierStack: layer.modifierStack, geometryConversion: layer.geometryConversion,
    model3d: layer.model3d && { position: layer.model3d.position, rotation: layer.model3d.rotation, scale: layer.model3d.scale, animation: layer.model3d.animation, inputValues: layer.model3dInputValues, parameters: layer.model3d.content?.parameters, turntable: layer.model3d.content?.turntable },
  }))
  const timelines = scene.timelines.flatMap(timeline => {
    const tracks = timeline.tracks.filter(track => {
      const match = track.target.match(/^layers\.([^.]+)\.(.+)$/)
      return match && ids.has(match[1]) && physicalPath.test(match[2])
    })
    return tracks.length ? [{ ...timeline, tracks, markers: undefined, segments: undefined, name: undefined }] : []
  })
  const fontIds = new Set(layers.flatMap(layer => layer.text ? fontCatalog(scene.assets).find(layer.text.fontFamily ?? '').map(font => font.asset.id) : []))
  const assets = scene.assets.filter(asset => fontIds.has(asset.id) || layers.some(layer => layer.mesh2d?.deformation?.assetId === asset.id))
    .map(asset => ({ id: asset.id, type: asset.type, url: asset.url }))
  const environmentRecord = environment.colliders.length || environment.accelerations.length ? { environment } : {}
  const { points, recordings } = particleEmissionInputs(scene, source, emitterId)
  const emission = points.size || recordings.length ? { emission: { points: Array.from(points), recordings: recordings.map(item => ({
    nodeId: item.nodeId, layerId: item.layerId, startMs: item.startMs, binding: item.binding, assetId: item.asset.id, url: item.asset.url, scale: item.scale,
  })) } } : {}
  const wires = particleWireInputs(scene, source, emitterId).map(input => input.signature)
  const sceneHash = hashCanonicalRecords('particle-scene-read-set-v1', [canonicalJson({ records, timelines, assets, ...environmentRecord, ...emission, ...(wires.length ? { wires } : {}), ...(parameterTimelineHash ? { parameterTimelineHash } : {}) })])
  return emissionSignature ? hashCanonicalRecords('particle-scene-with-3d-emission-v1', [sceneHash, emissionSignature]) : sceneHash
}
