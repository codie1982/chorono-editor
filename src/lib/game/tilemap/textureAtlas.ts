import { imageFrameTicks } from '../../asset/imageDocument/timing'
import { imageSheetLayout } from '../../asset/imageDocument/output'
import type { LayeredImageDocument } from '../../asset/imageDocument/types'
import { assetSourcePool } from '../../asset/sources'
import { editorOutputResources, outputBase64 } from '../../export/resources'
import { BoundedBinaryReader } from '../../resources/io'
import type { Asset } from '../../types/media'
import { isGameSourceId } from '../sourceValidation'
import { GAME_TILE_ATLAS_MAX_BYTES, GAME_TILE_ATLAS_MAX_SIDE, type GameTileAtlasKind, type GameTileAtlasV1 } from './types'
import { assertGameTileAtlas, GAME_TILE_IMAGE_MIMES } from './validation'

/** Check eligibility before allocating a repeated sheet. Return an actionable
 * reason in the picker and reuse it when importing or refreshing a tile set. */
export function textureAtlasIssue(asset: Asset | undefined): string | undefined {
  const doc = asset?.editableImage
  if (asset?.type !== 'spriteSheet' || !isGameSourceId(asset.id) || !doc || doc.frames.length < 2)
    return 'Apply a multi-frame Sprite in Texture Edit first.'
  if (doc.frames.some(frame => imageFrameTicks(doc, frame) !== 1))
    return 'Tile atlases require one tick per sprite frame.'
  try {
    const { width, height } = imageSheetLayout(doc)
    if (asset.width === width && asset.height === height && width <= GAME_TILE_ATLAS_MAX_SIDE && height <= GAME_TILE_ATLAS_MAX_SIDE)
      return undefined
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
  return 'Apply a Texture Edit atlas within 4096 pixels per side with its original layout.'
}

/** Editable Sprite assets carry the saved drawing and ordered frames. A raw
 * Sprite Sheet imported into 2D only has its grid in the layer using it. */
export function canUseTextureAtlas(asset: Asset | undefined): asset is Asset & { editableImage: LayeredImageDocument } {
  return !textureAtlasIssue(asset)
}

/** Pin the committed Texture output while converting its local Blob to the
 * same bounded portable raster used by a file atlas. A saved data URL can be
 * validated as-is. No decoding or regeneration of authored artwork is needed. */
async function textureRasterUrl(asset: Asset, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted()
  if (asset.url.startsWith('data:')) return asset.url
  if (!asset.url.startsWith('blob:')) throw new Error('Apply this sprite in Texture Edit to create a local atlas.')
  const result = await assetSourcePool.withAssets([asset], () => editorOutputResources.run(async (scope, active) => {
    const response = await fetch(asset.url, { signal: active })
    const mime = GAME_TILE_IMAGE_MIMES.find(type => type === response.headers.get('Content-Type'))
    if (!mime) throw new Error('The Texture Edit source does not contain a supported raster.')
    const reader = new BoundedBinaryReader({ maxBytes: GAME_TILE_ATLAS_MAX_BYTES, budget: scope.budget })
    const input = await reader.readResponse(response, { signal: active })
    try {
      const payload = outputBase64(scope, new Uint8Array(input.buffer), GAME_TILE_ATLAS_MAX_BYTES, active)
      const header = `data:${mime};base64,`
      return scope.own((header.length + payload.value.length) * 2, () => header + payload.value).value
    } finally { input.release() }
  }, { signal }))
  try {
    signal?.throwIfAborted()
    return result.value
  } finally { result.release() }
}

/** Prepare an independent Game atlas from a committed Texture Sprite. Refresh
 * compares source identity, layout and every frame ID before reading bytes,
 * preserving existing TileMap ordinals and cell dimensions. The caller
 * publishes against the captured Game revision and still-current asset. */
export async function acquireGameTextureAtlas(asset: Asset, kind: GameTileAtlasKind, previous?: GameTileAtlasV1,
  signal?: AbortSignal): Promise<GameTileAtlasV1> {
  signal?.throwIfAborted()
  const issue = textureAtlasIssue(asset)
  if (issue || !asset.editableImage) throw new Error(issue)
  const { frames, fps } = asset.editableImage
  const { width, height, columns, rows } = imageSheetLayout(asset.editableImage)
  const previousSource = previous?.texture
  if (previous && (!previousSource || previousSource.assetId !== asset.id || previous.kind !== kind || previous.columns !== columns
    || previous.rows !== rows || previous.asset.width !== width || previous.asset.height !== height
    || previousSource.frameIds.length !== frames.length || frames.some((id, index) => id !== previousSource.frameIds[index]))) {
    throw new Error('Texture frame order or layout changed. Save the changed Sprite as a new Texture asset to preserve existing tiles.')
  }
  const url = await textureRasterUrl(asset, signal)
  if (previous?.asset.url === url && previous.fps === fps) return previous
  const name = previous?.name ?? (asset.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || 'Texture Sprite')
  const raster = { id: previous?.asset.id ?? crypto.randomUUID(), name: asset.name, type: 'spriteSheet' as const, width, height,
    url, storage: { mode: 'embedded' as const } }
  const candidate: GameTileAtlasV1 = { version: 1, id: previous?.id ?? crypto.randomUUID(), revision: previous?.revision ?? 1,
    kind, name, asset: raster, columns, rows, frameCount: frames.length, fps, texture: { assetId: asset.id, frameIds: [...frames] } }
  assertGameTileAtlas(candidate)
  return candidate
}
