import type { UvPoint } from '../uv/modelUvChannels'
import { uvTileOrigin } from '../uv/uvTiles'

export const MAX_TEXTURE_PREVIEW_EDGE = 512
const MAX_TEXTURE_ATLAS_EDGE = 2048

/** Integer UDIM address to physical page lookup. Zero denotes a missing tile.
 * Physical page indices are stored one-based, in row-major image order. */
export interface TextureStackPageTable {
  readonly firstTile: number
  readonly columns: number
  readonly width: number
  readonly height: number
  readonly indices: Uint8Array
}

export interface TextureStackAtlasLayout {
  readonly width: number
  readonly height: number
  readonly cellWidth: number
  readonly cellHeight: number
  readonly scale: UvPoint
  readonly offset: UvPoint
  readonly tiles: readonly { id: number; x: number; y: number; resolution: UvPoint }[]
  readonly pages?: TextureStackPageTable
}

/** Fit a positive pixel size into the profile without upsampling. */
export function fitTexturePreview([width, height]: UvPoint, maxWidth = MAX_TEXTURE_PREVIEW_EDGE, maxHeight = MAX_TEXTURE_PREVIEW_EDGE): UvPoint {
  const scale = Math.min(1, maxWidth / width, maxHeight / height)
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

/** Place tile images using top-left pixel coordinates. The default preserves
 * one affine glTF sampler. With sparse pages enabled, a mostly empty span
 * uses a compact allocation and an integer address table instead. Texture
 * Sets supply at most 129 tiles, including the implicit base tile. */
export function textureStackAtlasLayout(sizes: Readonly<Record<number, UvPoint>>, maxWidth = MAX_TEXTURE_ATLAS_EDGE,
  maxHeight = MAX_TEXTURE_ATLAS_EDGE, sparsePages = false): TextureStackAtlasLayout {
  const tiles = Object.entries(sizes).map(([id, resolution]) => {
    const number = Number(id)
    const [u, v] = uvTileOrigin(number)
    return { id: number, u, v, resolution }
  })
  const minU = Math.min(...tiles.map(tile => tile.u)), maxU = Math.max(...tiles.map(tile => tile.u))
  const minV = Math.min(...tiles.map(tile => tile.v)), maxV = Math.max(...tiles.map(tile => tile.v))
  const columns = maxU - minU + 1, rows = maxV - minV + 1
  const spansLimit = columns > maxWidth || rows > maxHeight
  if (sparsePages && tiles.length && (spansLimit || columns * rows > 2 * tiles.length))
    return textureStackPageLayout(tiles, maxWidth, maxHeight)
  if (!tiles.length || spansLimit)
    throw new Error('Texture Set tile range exceeds the material atlas. Bring the tiles closer together.')
  const [cellWidth, cellHeight] = textureCellSize(tiles, columns, rows, maxWidth, maxHeight)
  return {
    width: cellWidth * columns, height: cellHeight * rows, cellWidth, cellHeight,
    scale: [1 / columns, 1 / rows], offset: [-minU / columns, maxV / rows],
    tiles: tiles.map(tile => ({ id: tile.id, x: (tile.u - minU) * cellWidth, y: (maxV - tile.v) * cellHeight,
      resolution: fitTexturePreview(tile.resolution, cellWidth, cellHeight) })),
  }
}

/** Limit equal page dimensions by the canvas budget and largest tile preview. */
function textureCellSize(tiles: readonly { resolution: UvPoint }[], columns: number, rows: number, maxWidth: number, maxHeight: number): UvPoint {
  const previews = tiles.map(tile => fitTexturePreview(tile.resolution))
  return [
    Math.min(Math.floor(maxWidth / columns), Math.max(...previews.map(size => size[0]))),
    Math.min(Math.floor(maxHeight / rows), Math.max(...previews.map(size => size[1]))),
  ]
}

/** Compact present tiles in numerical UDIM order. One extra image row holds
 * the empty-tile sample, which inherits the canvas's port-specific background.
 * The narrow R8 table stays bounded for the entire supported UDIM address space. */
function textureStackPageLayout(tiles: readonly { id: number; resolution: UvPoint }[], maxWidth: number, maxHeight: number): TextureStackAtlasLayout {
  const columns = Math.min(maxWidth, Math.ceil(Math.sqrt(tiles.length))), rows = Math.ceil(tiles.length / columns)
  const [cellWidth, cellHeight] = textureCellSize(tiles, columns, rows, maxWidth, maxHeight - 1)
  if (cellHeight < 1) throw new Error('Texture Set pages exceed the material texture budget.')
  const firstTile = tiles[0].id
  const span = tiles[tiles.length - 1].id - firstTile + 1
  const width = Math.min(256, span), height = Math.ceil(span / width)
  const indices = new Uint8Array(width * height)
  return {
    width: cellWidth * columns, height: cellHeight * rows + 1, cellWidth, cellHeight,
    scale: [1, 1], offset: [0, 0],
    pages: { firstTile, columns, width, height, indices },
    tiles: tiles.map((tile, i) => {
      indices[tile.id - firstTile] = i + 1
      return { id: tile.id, x: i % columns * cellWidth, y: Math.floor(i / columns) * cellHeight,
        resolution: fitTexturePreview(tile.resolution, cellWidth, cellHeight) }
    }),
  }
}
