import type { UvPoint } from '../uv/modelUvChannels'
import { uvTileOrigin } from '../uv/uvTiles'

export const MAX_TEXTURE_PREVIEW_EDGE = 512
const MAX_TEXTURE_ATLAS_EDGE = 2048

/** Fit a positive pixel size into the profile without upsampling. */
export function fitTexturePreview([width, height]: UvPoint, maxWidth = MAX_TEXTURE_PREVIEW_EDGE, maxHeight = MAX_TEXTURE_PREVIEW_EDGE): UvPoint {
  const scale = Math.min(1, maxWidth / width, maxHeight / height)
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

/** Derive a rectangular UDIM atlas in top-left image coordinates. Tiles use
 * equal normalized atlas rectangles and share one affine glTF sampler. Image
 * resampling inside each rectangle preserves the tile's authored UV meaning. */
export function textureStackAtlasLayout(sizes: Readonly<Record<number, UvPoint>>, maxWidth = MAX_TEXTURE_ATLAS_EDGE, maxHeight = MAX_TEXTURE_ATLAS_EDGE) {
  const tiles = Object.entries(sizes).map(([id, resolution]) => {
    const number = Number(id)
    const [u, v] = uvTileOrigin(number)
    return { id: number, u, v, resolution }
  })
  const minU = Math.min(...tiles.map(tile => tile.u)), maxU = Math.max(...tiles.map(tile => tile.u))
  const minV = Math.min(...tiles.map(tile => tile.v)), maxV = Math.max(...tiles.map(tile => tile.v))
  const columns = maxU - minU + 1, rows = maxV - minV + 1
  if (!tiles.length || columns > maxWidth || rows > maxHeight)
    throw new Error('Texture Set tile range exceeds the material atlas. Bring the tiles closer together.')
  const previews = tiles.map(tile => fitTexturePreview(tile.resolution))
  const cellWidth = Math.min(Math.floor(maxWidth / columns), Math.max(...previews.map(size => size[0])))
  const cellHeight = Math.min(Math.floor(maxHeight / rows), Math.max(...previews.map(size => size[1])))
  return {
    width: cellWidth * columns, height: cellHeight * rows, cellWidth, cellHeight,
    scale: [1 / columns, 1 / rows] as const, offset: [-minU / columns, maxV / rows] as const,
    tiles: tiles.map(tile => ({ id: tile.id, x: (tile.u - minU) * cellWidth, y: (maxV - tile.v) * cellHeight,
      resolution: fitTexturePreview(tile.resolution, cellWidth, cellHeight) })),
  }
}
