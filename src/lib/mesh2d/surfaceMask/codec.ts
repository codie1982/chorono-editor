import type { Asset, ChronoScene, Layer } from '../../types'
import type { Mesh2DGeometry } from '../../types/mesh2d'
import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { assertDynamicMeshAssets } from './dynamicMask'
import type { SurfaceMaskBinding, SurfaceMaskClip, SurfaceMaskRecipe } from './types'

export const SURFACE_MASK_STAMP_LIMIT = 4096
export const SURFACE_MASK_WORK_LIMIT = 8_000_000
const MAX_ENCODED = 2_000_000
const PREFIX = 'data:application/x-chorono-surface-mask+json;base64,'
const RULES = ['follow', 'distance', 'particleProjection', 'particleHit']
const geometryKeys = new WeakMap<readonly number[], Map<string, string>>()
const decoded = new WeakMap<Asset, SurfaceMaskClip>()

/** Bind the derived asset to its exact indexed UV layout. Animated vertex
 * positions never participate, so a baked stamp follows deformation. */
export function surfaceMaskGeometryKey(geometry: Mesh2DGeometry): string {
  const topology = geometry.topology.topologyHash
  let keys = geometryKeys.get(geometry.uvs)
  if (!keys) geometryKeys.set(geometry.uvs, keys = new Map())
  const prior = keys.get(topology)
  if (prior) return prior
  const key = hashCanonicalRecords('mesh-surface-mask-uv-v1', [topology, JSON.stringify(geometry.uvs)])
  keys.set(topology, key)
  return key
}

/** Validate portable settings before allocating output or sampling geometry. */
export function assertSurfaceMaskRecipe(value: unknown): asserts value is SurfaceMaskRecipe {
  const r = value as SurfaceMaskRecipe
  const range = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
  if (!r || typeof r.sourceId !== 'string' || !/^[\w-]{1,128}$/.test(r.sourceId) || !RULES.includes(r.rule)
    || !range(r.startMs, 0, 3_600_000) || !range(r.endMs, r.startMs, Math.min(r.startMs + 60_000, 3_600_000))
    || !range(r.sizePx, 0.1, 2048) || !range(r.spacingPx, 0.25, 2048) || !range(r.strength, 0, 1)
    || !range(r.aspect ?? 1, .05, 4) || !range(r.angleDeg ?? 0, -3600, 3600)
    || !range(r.offsetX ?? 0, -2048, 2048) || !range(r.offsetY ?? 0, -2048, 2048)
    || !range(r.dryHalfLifeMs, 0, 120_000) || ![128, 256, 512].includes(r.resolution)) {
    throw new Error('Invalid surface mask range, source or quality settings.')
  }
}

/** Validate sparse chronological stamps and bound the total raster workload.
 * UVs are dimensionless. Budget estimates conservatively include clamp/rounding. */
export function assertSurfaceMaskClip(value: unknown): asserts value is SurfaceMaskClip {
  const clip = value as SurfaceMaskClip
  if (!clip || clip.version !== 1 || !/^[0-9a-f]{16}$/.test(clip.geometryKey) || !/^[0-9a-f]{16}$/.test(clip.sourceKey)
    || !Array.isArray(clip.stamps) || clip.stamps.length > SURFACE_MASK_STAMP_LIMIT) throw new Error('Invalid surface mask playback asset.')
  assertSurfaceMaskRecipe(clip.recipe)
  let work = 0, previous = clip.recipe.startMs
  for (const s of clip.stamps) {
    if (!s || ![s.timeMs, s.u, s.v, s.ux, s.uy, s.vx, s.vy, s.strength].every(Number.isFinite)
        || s.timeMs < previous || s.timeMs > clip.recipe.endMs || s.u < -1e-7 || s.u > 1 + 1e-7 || s.v < -1e-7 || s.v > 1 + 1e-7
        || s.strength < 0 || s.strength > 1 || [s.ux, s.uy, s.vx, s.vy].some(axis => Math.abs(axis) > 64)) {
      throw new Error('Invalid or unordered surface stamp.')
    }
    previous = s.timeMs
    work += Math.min(clip.recipe.resolution, Math.ceil(2 * (Math.abs(s.ux) + Math.abs(s.vx)) * clip.recipe.resolution) + 2)
      * Math.min(clip.recipe.resolution, Math.ceil(2 * (Math.abs(s.uy) + Math.abs(s.vy)) * clip.recipe.resolution) + 2)
    if (work > SURFACE_MASK_WORK_LIMIT) throw new Error('Surface mask exceeds the raster budget. Shorten the range, reduce resolution or increase spacing.')
  }
}

/** Encode one managed, portable asset. The payload contains sparse ASCII JSON
 * events and never stores dense video or checkpoint rasters. */
export function makeSurfaceMaskAsset(id: string, name: string, clip: SurfaceMaskClip): Asset {
  assertSurfaceMaskClip(clip)
  const payload = btoa(JSON.stringify(clip))
  if (payload.length > MAX_ENCODED) throw new Error('Surface mask clip exceeds the storage limit.')
  return { id, name, type: 'meshSurfaceMask', url: PREFIX + payload, storage: { mode: 'embedded', originalFileName: 'surface-mask.chmask' } }
}

/** Decode the owned portable clip once per immutable asset. External URLs are
 * refused by this v1 format. Invalid data never enters the raster cache. */
export function readSurfaceMaskAsset(asset: Asset | undefined): SurfaceMaskClip {
  if (!asset || asset.type !== 'meshSurfaceMask' || !asset.url.startsWith(PREFIX) || asset.url.length > PREFIX.length + MAX_ENCODED)
    throw new Error('The baked surface mask asset is missing or incompatible.')
  const prior = decoded.get(asset)
  if (prior) return prior
  const clip: unknown = JSON.parse(atob(asset.url.slice(PREFIX.length)))
  assertSurfaceMaskClip(clip)
  decoded.set(asset, clip)
  return clip
}

/** Validate the source binding. Clip compatibility uses the current UV hash
 * at render time so newly edited geometry can still be opened and re-baked. */
export function assertSurfaceMaskBinding(layer: Layer, b: SurfaceMaskBinding): void {
  if (layer.type !== 'mesh2d' || !layer.mesh2d || !b || b.version !== 1 || typeof b.enabled !== 'boolean'
    || typeof b.assetId !== 'string' || !/^[\w-]{1,128}$/.test(b.assetId) || !b.look || !/^#[0-9a-f]{6}$/i.test(b.look.color)
    || (b.look.textureAssetId !== undefined && !/^[\w-]{1,128}$/.test(b.look.textureAssetId))) {
    throw new Error('Invalid Mesh2D surface mask binding.')
  }
  assertSurfaceMaskRecipe(b.recipe)
}

/** Check portable references once at document admission, not each frame. */
export function assertSceneSurfaceMasks(scene: Pick<ChronoScene, 'layers' | 'assets'>): void {
  assertDynamicMeshAssets(scene)
  for (const layer of scene.layers) if (layer.surfaceMask2d !== undefined) {
    const binding = layer.surfaceMask2d
    assertSurfaceMaskBinding(layer, binding)
    readSurfaceMaskAsset(scene.assets?.find(a => a.id === binding.assetId))
  }
}
