import type { MaterialTexturePortId } from '../material/materialGraph'
import { BASE_UV_TILE } from '../uv/uvTiles'
import { modelTextureCanvas, readModelTexturePixels } from './modelTexturePixels'
import type { ModelTextureStackBinding } from './modelTextureStackBinding'
import { rasterTextureLayers } from './rasterTextureLayers'
import type { textureStackAtlasLayout } from './textureStackAtlas'

/** Composite each declared texture into its own atlas cell. Borrow the
 * linked image for tile 1001. The caller owns the sole returned canvas.
 * Rendering and GLB sampling use the same atlas and affine transform. */
export function drawTextureStackAtlas(binding: ModelTextureStackBinding, port: MaterialTexturePortId,
  layout: ReturnType<typeof textureStackAtlasLayout>) {
  const { canvas, context } = modelTextureCanvas(layout.width, layout.height)
  const id = binding.set.images[port], image = id ? binding.image(id) : undefined
  if (id && !image) throw new Error('The Texture Set source image is unavailable.')
  const scratch = modelTextureCanvas(layout.cellWidth, layout.cellHeight)
  const layers = (binding.set.layers ?? []).filter(layer => layer.port === port)
  const faceIds = layers.some(layer => layer.mask?.source.kind === 'faceIds' && layer.mask.source.topology === binding.faces?.topology)
    ? binding.faces?.read() : undefined
  for (const tile of layout.tiles) {
    const [width, height] = tile.resolution
    const source = image && tile.id === BASE_UV_TILE ? readModelTexturePixels(image, width, height) : undefined
    const pixels = rasterTextureLayers({ port, tile: tile.id, width, height, source, layers, faceIds, resolution: binding.tiles[tile.id] })
    const tileImage = new ImageData(pixels, width, height)
    if (width === layout.cellWidth && height === layout.cellHeight) context.putImageData(tileImage, tile.x, tile.y)
    else {
      scratch.context.putImageData(tileImage, 0, 0)
      context.drawImage(scratch.canvas, 0, 0, width, height, tile.x, tile.y, layout.cellWidth, layout.cellHeight)
    }
  }
  return canvas
}
