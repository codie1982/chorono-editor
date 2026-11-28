import type { MaterialTexturePortId } from '../material/materialGraph'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { modelTextureCanvas, readModelTexturePixels } from './modelTexturePixels'
import { modelTextureInputImage } from './modelTextureSets'
import { activeMeshBakeRecords, type ModelTextureStackBinding } from './modelTextureStackBinding'
import { rasterTextureLayers } from './rasterTextureLayers'
import type { TextureStackAtlasLayout } from './textureStackAtlas'

/** Composite each declared texture into its own atlas cell. Borrow the
 * linked image for tile 1001. The caller owns the sole returned canvas.
 * Accepts affine or compact tile placement. The empty region keeps the
 * same background for dense holes and the sparse fallback sample. */
export function drawTextureStackAtlas(binding: ModelTextureStackBinding, port: MaterialTexturePortId,
  layout: TextureStackAtlasLayout) {
  const { canvas, context } = modelTextureCanvas(layout.width, layout.height)
  const id = modelTextureInputImage(binding.set, port), image = id ? binding.image(id) : undefined
  if (id && !image) throw new Error('The Texture Set source image is unavailable.')
  const bake = activeMeshBakeRecords(binding, port)
  const neutral = port === 'normalMap' ? [128, 128, 255, 255] : [255, 255, 255, 255]
  if (bake) {
    context.fillStyle = port === 'normalMap' ? '#8080ff' : '#fff'
    context.fillRect(0, 0, layout.width, layout.height)
  }
  const scratch = modelTextureCanvas(layout.cellWidth, layout.cellHeight)
  const layers = (binding.set.layers ?? []).filter(layer => layer.port === port)
  const faceIds = layers.some(layer => layer.mask?.source.kind === 'faceIds' && layer.mask.source.topology === binding.faces?.topology)
    ? binding.faces?.read() : undefined
  for (const tile of layout.tiles) {
    const [width, height] = tile.resolution
    const bakedId = bake && bake.find(record => record.tile === tile.id)?.assetId
    const bakedImage = bakedId ? binding.image(bakedId) : undefined
    const input = bakedImage ?? (tile.id === BASE_UV_TILE ? image : undefined)
    const source = input ? readModelTexturePixels(input, width, height) : undefined
    const pixels = bakedImage && source && !layers.some(layer => layer.enabled)
      ? source
      : rasterTextureLayers({ port, tile: tile.id, width, height, source, layers, faceIds, resolution: binding.tiles[tile.id] })
    if (bake) for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) pixels.set(neutral, i)
    }
    const tileImage = new ImageData(pixels, width, height)
    if (width === layout.cellWidth && height === layout.cellHeight) context.putImageData(tileImage, tile.x, tile.y)
    else {
      scratch.context.putImageData(tileImage, 0, 0)
      context.drawImage(scratch.canvas, 0, 0, width, height, tile.x, tile.y, layout.cellWidth, layout.cellHeight)
    }
  }
  return canvas
}
