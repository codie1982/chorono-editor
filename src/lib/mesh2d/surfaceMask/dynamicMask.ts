import type { Asset, ChronoScene, Layer } from '../../types'
import type { ModifierRecord } from '../../modifiers/types'

/** Dynamic Mesh recipes write into the receiving mesh's normalized UV atlas.
 * Time is composition ms. Particle radius is in composition pixels. */
export interface DynamicMeshTarget { layerId: string; maskAssetId?: string; radiusPx?: number }
export interface DynamicMeshRecipe {
  targets: readonly DynamicMeshTarget[]
  startMs: number
  endMs: number
  resolution: 128 | 256 | 512
}
export interface DynamicMeshBinding {
  modifierId: string
  recipe: DynamicMeshRecipe
  assetId?: string
  textureAId?: string
  textureBId?: string
}
/** Each sparse run replaces consecutive atlas bytes with higher coverage.
 * A texel belongs to the earliest frame that reached its sampled coverage. */
export interface DynamicMeshClip {
  version: 2
  recipe: DynamicMeshRecipe
  geometryKey: string
  sourceKey: string
  frames: readonly { timeMs: number; runs: readonly number[] }[]
}

export const DYNAMIC_MESH_MODIFIER = 'dynamicMesh'
export const DYNAMIC_MESH_MASK_FRAME_LIMIT = 3601
export const DYNAMIC_MESH_MASK_RUN_LIMIT = 100_000
const prefix = 'data:application/x-chorono-dynamic-mask+json;base64,'
const maxEncoded = 2_000_000
const decoded = new WeakMap<Asset, DynamicMeshClip>()
const masks = new WeakMap<DynamicMeshClip, { coverage: Uint8Array; cursor: number }>()
const id = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,128}$/.test(value)
const optionalId = (value: unknown): value is string | undefined => value === undefined || id(value)

/** Read settings without allocating derived arrays. Omission uses the
 * modifier's explicit document-duration sentinel (endMs = 0). */
export function readDynamicMeshSettings(record: Pick<ModifierRecord, 'id' | 'settings'>): DynamicMeshBinding {
  const { targets, resolution, startMs, endMs, bakeAssetId, textureAId, textureBId } = record.settings
  if (!Array.isArray(targets) || targets.length > 16 || ![128, 256, 512].includes(resolution as number) ||
      typeof startMs !== 'number' || !Number.isFinite(startMs) || startMs < 0 ||
      typeof endMs !== 'number' || !Number.isFinite(endMs) || endMs < 0 ||
      !optionalId(bakeAssetId) || !optionalId(textureAId) || !optionalId(textureBId)) {
    throw new Error('Invalid Dynamic Mesh range, texture or resolution.')
  }
  const seen = new Set<string>()
  for (const item of targets) {
    if (!item || !id(item.layerId) || seen.has(item.layerId) || !optionalId(item.maskAssetId) ||
        (item.radiusPx !== undefined && (!Number.isFinite(item.radiusPx) || item.radiusPx < .25 || item.radiusPx > 512)))
      throw new Error('Invalid or duplicate Dynamic Mesh target.')
    seen.add(item.layerId)
  }
  return { modifierId: record.id, recipe: { targets, startMs, endMs, resolution: resolution as DynamicMeshRecipe['resolution'] },
    assetId: bakeAssetId, textureAId, textureBId }
}

/** True when an enabled stage uses an explicit two-image material, whether
 * the layer still owns its stack or was already flattened for output. */
export function hasDynamicMeshPlayback(layer: Layer): boolean {
  const baked = layer.modifierStack?.source.kind === 'mesh2d' ? layer.modifierStack.source.mesh.dynamicMasks
    : layer.modifierStack ? undefined : layer.mesh2d?.dynamicMasks
  return !!(baked?.some(binding => binding.textureAId && binding.textureBId) ||
    layer.modifierStack?.modifiers.some(row => row.type === DYNAMIC_MESH_MODIFIER && row.enabled && row.settings.textureAId && row.settings.textureBId))
}

/** Resolve typed references from every authored or previously collapsed stage
 * so dependency validation and asset cleanup agree on ownership. */
export function dynamicMeshBindings(layer: Layer): readonly DynamicMeshBinding[] {
  return [
    ...(layer.modifierStack
      ? layer.modifierStack.source.kind === 'mesh2d' ? layer.modifierStack.source.mesh.dynamicMasks ?? [] : []
      : layer.mesh2d?.dynamicMasks ?? []),
    ...(layer.modifierStack?.modifiers.filter(row => row.type === DYNAMIC_MESH_MODIFIER).map(readDynamicMeshSettings) ?? []),
  ]
}

/** Check persisted bindings and managed assets at document admission. Stale
 * target IDs are allowed so a source stays editable after target deletion. */
export function assertDynamicMeshAssets(scene: Pick<ChronoScene, 'layers' | 'assets'>): void {
  const assets = new Map(scene.assets?.map(asset => [asset.id, asset]))
  for (const layer of scene.layers) for (const binding of dynamicMeshBindings(layer)) {
    readDynamicMeshSettings({ id: binding.modifierId, settings: { ...binding.recipe, bakeAssetId: binding.assetId,
      textureAId: binding.textureAId, textureBId: binding.textureBId } })
    for (const id of [binding.textureAId, binding.textureBId, ...binding.recipe.targets.map(target => target.maskAssetId)]) {
      if (id && assets.get(id)?.type !== 'image') throw new Error('A Dynamic Mesh image asset is missing.')
    }
    if (binding.assetId) readDynamicMeshAsset(assets.get(binding.assetId))
  }
}

/** These are stored references, including images and generated contact data. */
export function dynamicMeshAssetIds(layer: Layer): readonly string[] {
  return dynamicMeshBindings(layer).flatMap(binding => [
    binding.assetId, binding.textureAId, binding.textureBId, ...binding.recipe.targets.map(target => target.maskAssetId),
  ].filter((id): id is string => id !== undefined))
}

/** Validate parsed portable coverage and bound both admission and playback. */
export function assertDynamicMeshClip(clip: DynamicMeshClip): void {
  if (!clip || clip.version !== 2 || !clip.recipe || !/^[0-9a-f]{16}$/.test(clip.geometryKey) ||
      !/^[0-9a-f]{16}$/.test(clip.sourceKey) || !Array.isArray(clip.frames) || clip.frames.length > DYNAMIC_MESH_MASK_FRAME_LIMIT)
    throw new Error('Invalid Dynamic Mesh playback.')
  const { recipe } = readDynamicMeshSettings({ id: 'playback', settings: { ...clip.recipe } })
  if (!recipe.targets.length || recipe.endMs <= recipe.startMs || recipe.endMs - recipe.startMs > 60_000) throw new Error('Invalid Dynamic Mesh playback range.')
  const count = recipe.resolution ** 2, coverage = new Uint8Array(count)
  let previous = recipe.startMs, runs = 0, work = 0
  for (const frame of clip.frames) {
    if (!frame || !Number.isFinite(frame.timeMs) || frame.timeMs < previous || frame.timeMs > recipe.endMs ||
        !Array.isArray(frame.runs) || frame.runs.length % 3) throw new Error('Unordered Dynamic Mesh playback.')
    previous = frame.timeMs
    runs += frame.runs.length / 3
    if (runs > DYNAMIC_MESH_MASK_RUN_LIMIT) throw new Error('Dynamic Mesh playback exceeds its storage budget.')
    let last = 0
    for (let i = 0; i < frame.runs.length; i += 3) {
      const first = frame.runs[i], length = frame.runs[i + 1], alpha = frame.runs[i + 2]
      if (!Number.isInteger(first) || !Number.isInteger(length) || !Number.isInteger(alpha) ||
          first < last || length < 1 || first + length > count || alpha < 1 || alpha > 255)
        throw new Error('Invalid Dynamic Mesh coverage run.')
      work += length
      if (work > count * 16) throw new Error('Dynamic Mesh playback exceeds its raster budget.')
      last = first + length
      for (let index = first; index < last; index++) {
        if (alpha <= coverage[index]) throw new Error('Dynamic Mesh coverage must increase.')
        coverage[index] = alpha
      }
    }
  }
}

/** Encode the versioned portable events without storing scratch rasters or
 * Canvas handles. The v1 Surface Mask codec still owns existing projects. */
export function makeDynamicMeshAsset(id: string, name: string, clip: DynamicMeshClip): Asset {
  assertDynamicMeshClip(clip)
  const payload = btoa(JSON.stringify(clip))
  if (payload.length > maxEncoded) throw new Error('Dynamic Mesh bake exceeds the portable storage budget.')
  return { id, name, type: 'meshSurfaceMask', url: prefix + payload, storage: { mode: 'embedded', originalFileName: 'dynamic-mesh.chmask' } }
}

export function readDynamicMeshAsset(asset?: Asset): DynamicMeshClip {
  if (!asset || asset.type !== 'meshSurfaceMask' || !asset.url.startsWith(prefix) || asset.url.length > prefix.length + maxEncoded)
    throw new Error('Dynamic Mesh bake asset is missing or incompatible.')
  const prior = decoded.get(asset)
  if (prior) return prior
  const clip = JSON.parse(atob(asset.url.slice(prefix.length))) as DynamicMeshClip
  assertDynamicMeshClip(clip)
  decoded.set(asset, clip)
  return clip
}

/** Sample solver-free coverage in composition time. A grayscale map has
 * white where coverage is zero and black at 255. Only one raster is kept per
 * live clip. Seeking backward replays bounded runs from the beginning. */
export function dynamicMeshPixels(clip: DynamicMeshClip, timeMs: number, grayscale = false): Uint8ClampedArray {
  if (!Number.isFinite(timeMs)) throw new Error('Dynamic Mesh sample time must be finite.')
  let state = masks.get(clip)
  if (!state) {
    state = { coverage: new Uint8Array(clip.recipe.resolution ** 2), cursor: 0 }
    masks.set(clip, state)
  }
  if (state.cursor > 0 && clip.frames[state.cursor - 1].timeMs > timeMs) {
    state.coverage.fill(0)
    state.cursor = 0
  }
  for (; state.cursor < clip.frames.length && clip.frames[state.cursor].timeMs <= timeMs; state.cursor++) {
    const { runs } = clip.frames[state.cursor]
    for (let i = 0; i < runs.length; i += 3) state.coverage.fill(runs[i + 2], runs[i], runs[i] + runs[i + 1])
  }
  const rgba = new Uint8ClampedArray(state.coverage.length * 4)
  for (let i = 0; i < state.coverage.length; i++) {
    const alpha = state.coverage[i], j = i * 4
    rgba[j] = rgba[j + 1] = rgba[j + 2] = grayscale ? 255 - alpha : 255
    rgba[j + 3] = grayscale ? 255 : alpha
  }
  return rgba
}
