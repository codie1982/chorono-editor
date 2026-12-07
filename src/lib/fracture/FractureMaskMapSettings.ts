import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { resolveMesh2DTextureTransform } from '@/lib/mesh2d/Mesh2DTextureMapping'
import type { Asset } from '@/lib/types'
import type { FractureMaskMap } from '@/lib/types/fracture'
import { FRACTURE_MAX_MASK_GAP_PX } from './FractureMaskTrace'

const revisions = new WeakMap<Asset, string>()

/** Validate the active raster guide and its authored placement. The raster
 * threshold is normalized and gap distance is in original image pixels. */
export function normalizeFractureMaskMap(value: FractureMaskMap): FractureMaskMap {
  if (value?.schemaVersion !== 1 || typeof value.assetId !== 'string' || !value.assetId || value.assetId.length > 128) {
    throw new Error('Choose an image asset for Mask Map.')
  }
  const { assetId, threshold, gapTolerancePx } = value
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
    throw new RangeError('Mask Map threshold must be greater than 0 and at most 1.')
  }
  if (!Number.isFinite(gapTolerancePx) || gapTolerancePx < 0 || gapTolerancePx > FRACTURE_MAX_MASK_GAP_PX) {
    throw new RangeError('Mask Map gap tolerance must be between 0 and 32 image pixels.')
  }
  const { schemaVersion, fit, offsetX, offsetY, scaleX, scaleY, rotationDeg, pivotU, pivotV, flipX, flipY } =
    resolveMesh2DTextureTransform(value.transform)
  return { schemaVersion: 1, assetId, threshold, gapTolerancePx,
    transform: { schemaVersion, fit, offsetX, offsetY, scaleX, scaleY, rotationDeg, pivotU, pivotV, flipX, flipY } }
}

/** Capture the immutable scene image's current link, dimensions and Texture
 * Edit recipe. Re-applying Texture Edit creates a replacement Asset record.
 * The memo owns no raster and becomes collectible with its scene record. */
export function fractureMaskAssetRevision(assets: readonly Asset[], id: string): string {
  const asset = assets.find(item => item.id === id && item.type === 'image')
  if (!asset) throw new Error('Relink the Mask Map image before previewing.')
  const prior = revisions.get(asset)
  if (prior) return prior
  const revision = hashCanonicalRecords('fracture-mask-image-v1', [canonicalJson({
    id, width: asset.width, height: asset.height, url: asset.url, storage: asset.storage, recipe: asset.editableImage,
  })])
  revisions.set(asset, revision)
  return revision
}
