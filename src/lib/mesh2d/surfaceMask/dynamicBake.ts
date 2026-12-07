import type { ChronoScene, Layer } from '../../types'
import type { BakeAdapter, BakePreparationContext } from '../../bake/BakeContracts'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { canonicalJson, hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { hasSpatial25D } from '../../depth25d/SpatialFrame'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { createLayerWorldMatrixResolver } from '../../geometry/resolveLayerWorldMatrix'
import { AssetIndex } from '../../asset/AssetIndex'
import { meshDeformationAssetService } from '../../asset/meshDeformation'
import { resolveMesh2DDeformation } from '../deformation/resolveMesh2DDeformation'
import { surfaceMaskGeometryKey } from './codec'
import { acquireSurfaceParticlePlayback } from './surfaceParticles'
import { DynamicTargetAlpha } from './dynamicTargetAlpha'
import { dynamicContactSchedule, type DynamicParticleCadence } from './dynamicContactSchedule'
import { encodeDynamicContactFrame, rasterizeDynamicContact } from './dynamicRaster'
import { assertDynamicMeshClip, DYNAMIC_MESH_MASK_FRAME_LIMIT, DYNAMIC_MESH_MASK_RUN_LIMIT, DYNAMIC_MESH_MODIFIER, readDynamicMeshSettings, type DynamicMeshClip } from './dynamicMask'

export interface DynamicMeshBakeRequest { layerId: string; modifierId: string }
const MAX_BAKE_WORK = 190_000_000
const targetTypes = new Set(['shape', 'text', 'image', 'video', 'frameSequence', 'path', 'pathStroke', 'spline', 'mesh2d', 'particleEmitter'])

/** Targets are flat drawable shapes or existing 2D particle playback. */
export function isDynamicMeshTarget(layer: Layer, receiverId: string): boolean {
  return layer.id !== receiverId && targetTypes.has(layer.type) && !(layer.type === 'path' && layer.pathRole === 'motion') &&
    !layer.mesh2d?.spatial
}

/** Resolve one authored row. Its baked result and A/B textures are separate
 * from source geometry and contact settings. */
export function dynamicMeshBinding(scene: ChronoScene, { layerId, modifierId }: DynamicMeshBakeRequest) {
  const layer = scene.layers.find(candidate => candidate.id === layerId)
  const row = layer?.modifierStack?.modifiers.find(candidate => candidate.id === modifierId && candidate.type === DYNAMIC_MESH_MODIFIER && candidate.enabled)
  if (!layer?.mesh2d || !row) throw new Error('Choose an enabled Dynamic Mesh modifier.')
  return readDynamicMeshSettings(row)
}

/** Conservative authoring identity. Changes to geometry/animation/matte
 * inputs invalidate preview, while this row's appearance stays independently editable. */
export function dynamicMeshSourceKey(scene: ChronoScene, request: DynamicMeshBakeRequest): string {
  const binding = dynamicMeshBinding(scene, request)
  const layers = scene.layers.map(layer => layer.id === request.layerId && layer.modifierStack ? {
    ...layer, mesh2d: layer.mesh2d && { ...layer.mesh2d, dynamicMasks: layer.mesh2d.dynamicMasks?.filter(mask => mask.modifierId !== request.modifierId) },
    modifierStack: { ...layer.modifierStack, modifiers: layer.modifierStack.modifiers.filter(row => row.id !== request.modifierId) },
  } : layer)
  const assetIndex = new AssetIndex()
  assetIndex.build(layers)
  const writers = new Map(scene.layers.map(layer => [layer.id, layer]))
  const explicit = new Set(binding.recipe.targets.flatMap(target => {
    return [writers.get(target.layerId)?.particleEmitter?.playback?.assetId, target.maskAssetId]
  }))
  const scope = binding.recipe.targets.some(target => writers.get(target.layerId)?.type === 'particleEmitter')
    ? 'dynamic-mesh-contact-v3' : 'dynamic-mesh-contact-v2'
  return hashCanonicalRecords(scope, [canonicalJson({
    request, recipe: binding.recipe, composition: scene.composition, layers, timelines: scene.timelines,
    parameters: scene.parameters, parameterWires: scene.parameterWires, bindings: scene.bindings,
    assets: scene.assets.filter(asset => explicit.has(asset.id) || !assetIndex.isOrphan(asset.id)).map(({ id, type, url }) => ({ id, type, url })),
  })])
}

/** Compile pre-applied particle frames and evaluated target silhouettes into
 * UV-space runs. Uses the document BakeService and no live solver. Scratch
 * leases belong to the job and are dropped on completion/error/cancellation. */
export class DynamicMeshBakeAdapter implements BakeAdapter<DynamicMeshBakeRequest, DynamicMeshClip> {
  readonly kind = 'dynamicMesh'
  constructor(private readonly scene: ChronoScene) {}

  async prepare(request: DynamicMeshBakeRequest, context: BakePreparationContext): Promise<DynamicMeshClip> {
    const { signal } = context
    const scene = this.scene, binding = dynamicMeshBinding(scene, request)
    const receiver = scene.layers.find(layer => layer.id === request.layerId)!
    const recipe = { ...binding.recipe, endMs: binding.recipe.endMs || scene.composition.durationMs }
    if (signal.aborted) throw new Error('Dynamic Mesh bake cancelled.')
    if (receiver.instanceOf || receiver.mesh2d?.spatial || hasSpatial25D(scene))
      throw new Error('Dynamic Mesh contact requires an editable flat 2D receiver.')
    assertLayerAncestors(scene, receiver, { editable: true })
    if (!recipe.targets.length || recipe.endMs <= recipe.startMs || recipe.endMs > scene.composition.durationMs || recipe.endMs - recipe.startMs > 60_000)
      throw new Error('Add one or more targets and choose a range of up to 60 seconds inside the composition.')
    const first = prepareRenderFrame(scene, recipe.startMs).scene.layers.find(layer => layer.id === receiver.id)?.mesh2d
    if (!first) throw new Error('The Dynamic Mesh receiver has no evaluated mesh.')
    const geometryKey = surfaceMaskGeometryKey(first.geometry), sourceKey = dynamicMeshSourceKey(scene, request)
    const deformationAsset = scene.assets.find(asset => asset.id === first.deformation?.assetId)
    const deformation = deformationAsset ? await meshDeformationAssetService.acquire(deformationAsset, { signal }) : undefined
    const captures: DynamicTargetAlpha[] = []
    const cadences: (DynamicParticleCadence | undefined)[] = []
    try {
      for (const target of recipe.targets) {
        const layer = scene.layers.find(item => item.id === target.layerId)
        if (!layer || !isDynamicMeshTarget(layer, request.layerId)) throw new Error('A Dynamic Mesh target is missing or unsupported.')
        const particle = layer.type === 'particleEmitter' ? await acquireSurfaceParticlePlayback(scene, layer, recipe, signal, 'held') : undefined
        try { captures.push(await DynamicTargetAlpha.acquire(scene, layer, target, recipe.resolution, signal, particle)) }
        catch (error) { particle?.release(); throw error }
        cadences.push(particle && { origin: particle.origin, stepHz: particle.clip.identity.stepHz, first: particle.first, last: particle.last })
      }
      const frames: DynamicMeshClip['frames'][number][] = [], size = recipe.resolution
      const previous = new Uint8Array(size ** 2), current = new Uint8Array(size ** 2)
      let work = 0, runs = 0, index = 0
      const spend = (pixels: number) => {
        work += pixels
        if (signal.aborted) throw new Error('Dynamic Mesh bake cancelled.')
        if (work > MAX_BAKE_WORK) throw new Error('Contact sampling budget reached. Shorten the range, use fewer targets or lower the resolution.')
      }
      const allTargets = captures.map((_, target) => target)
      const schedule = dynamicContactSchedule(recipe.startMs, recipe.endMs, cadences)
      for (let next = schedule.next(); !next.done; next = schedule.next()) {
        const { timeMs, regular, targets } = next.value
        spend(size ** 2)
        const frame = prepareRenderFrame(scene, timeMs)
        const layer = frame.scene.layers.find(item => item.id === receiver.id)!
        if (!layer.mesh2d || surfaceMaskGeometryKey(layer.mesh2d.geometry) !== geometryKey)
          throw new Error('Receiver UVs or topology change inside this range. Use a fixed UV layout.')
        const world = createLayerWorldMatrixResolver(frame.scene, timeMs, frame.overrides)
        const evaluated = resolveMesh2DDeformation(layer, deformation?.value, timeMs)
        if (evaluated.status !== 'rest' && evaluated.status !== 'playing') throw new Error('The receiver deformation recording is missing or stale.')
        const geometry = layer.mesh2d.geometry, positions = evaluated.positions ?? geometry.positions
        current.set(previous)
        for (const target of regular ? allTargets : targets) {
          const sample = await captures[target].sample(frame, spend)
          if (sample) rasterizeDynamicContact(size, current, geometry, positions, world(layer), sample, spend)
        }
        const diff = encodeDynamicContactFrame(previous, current)
        runs += diff.length / 3
        if (runs > DYNAMIC_MESH_MASK_RUN_LIMIT) throw new Error('The bake exceeds the contact map storage budget. Reduce the resolution or range.')
        if (diff.length) {
          if (frames.length >= DYNAMIC_MESH_MASK_FRAME_LIMIT) throw new Error('Too many contact frames. Shorten the range.')
          frames.push({ timeMs, runs: diff })
        }
        if (index++ % 8 === 0) {
          context.reportProgress({ value: (timeMs - recipe.startMs) / (recipe.endMs - recipe.startMs), phase: 'sample', message: `${frames.length} contact frames` })
          await new Promise<void>(resolve => setTimeout(resolve, 0))
        }
      }
      const clip: DynamicMeshClip = { version: 2, recipe, geometryKey, sourceKey, frames }
      assertDynamicMeshClip(clip)
      return clip
    } finally {
      for (const target of captures) target.release()
      deformation?.release()
    }
  }
}
