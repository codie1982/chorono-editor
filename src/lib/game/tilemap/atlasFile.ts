import { editorMediaProbes } from '../../asset/metadata/editorMediaProbes'
import { editorOutputResources, outputBlobBase64 } from '../../export/resources'
import { GAME_TILE_ATLAS_MAX_BYTES, GAME_TILE_ATLAS_MAX_SIDE, type GameTileAtlasImage } from './types'
import { GAME_TILE_IMAGE_MIMES } from './validation'

/** Decode a bounded local raster through the existing media probe. Persist
 * the original bytes as a portable Asset within the owning Game command.
 * Cancellation releases temporary media and output handles before returning. */
export async function readGameTileAtlasImage(file: File, signal?: AbortSignal): Promise<GameTileAtlasImage> {
  const mime = GAME_TILE_IMAGE_MIMES.find(type => type === file.type.toLowerCase())
  if (!mime || !file.size || file.size > GAME_TILE_ATLAS_MAX_BYTES) {
    throw new Error('Choose a PNG, JPEG, WebP or AVIF image up to 1 MiB.')
  }
  const { width, height } = await editorMediaProbes.image(file, { signal })
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > GAME_TILE_ATLAS_MAX_SIDE || height > GAME_TILE_ATLAS_MAX_SIDE) {
    throw new Error('The atlas image must be within 4096 pixels per side.')
  }
  const result = await editorOutputResources.run(async (scope, active) => {
    const payload = await outputBlobBase64(scope, file, GAME_TILE_ATLAS_MAX_BYTES, active)
    return `data:${mime};base64,${payload.value}`
  }, { signal })
  try {
    return { id: crypto.randomUUID(), name: file.name.slice(0, 120), type: 'spriteSheet', url: result.value, width, height,
      storage: { mode: 'embedded', originalFileName: file.name.slice(0, 255) } }
  } finally { result.release() }
}
