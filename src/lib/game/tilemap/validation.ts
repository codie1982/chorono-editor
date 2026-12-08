import { isGameSourceId, isGameSourceName, assertUniqueGameSourceRecords } from '../sourceValidation'
import { GAME_EMPTY_TILE, GAME_TILE_ATLAS_MAX_BYTES, GAME_TILE_ATLAS_MAX_FRAMES, GAME_TILE_ATLAS_MAX_SIDE,
  GAME_TILE_MAP_MAX_CELL_SIDE, GAME_TILE_MAP_MAX_GRID_SIDE, GAME_TILE_MAP_MAX_SIDE,
  type GameTileAtlasV1, type GameTileMapDraft, type GameTileMapV1 } from './types'

export const GAME_TILE_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] as const
const dataHeader = /^data:(image\/(?:png|jpeg|webp|avif));base64,/
const base64 = /^[A-Za-z0-9+/]+={0,2}$/

const positiveInt = (value: number, max: number): boolean => Number.isSafeInteger(value) && value > 0 && value <= max

/** Validate a bounded portable atlas. Reimport keeps the grid and tile indices
 * stable. Each source rectangle must contain an integral number of pixels. */
export function assertGameTileAtlas(atlas: GameTileAtlasV1): void {
  if (atlas.version !== 1 || !isGameSourceId(atlas.id) || !isGameSourceName(atlas.name)
    || (atlas.kind !== 'tileset' && atlas.kind !== 'sprite-sheet') || !positiveInt(atlas.revision, Number.MAX_SAFE_INTEGER)) {
    throw new Error('Invalid Sprite Sheet or Tileset identity.')
  }
  const asset = atlas.asset
  const header = typeof asset?.url === 'string' ? dataHeader.exec(asset.url)?.[0] : undefined
  if (!asset || !header || asset.type !== 'spriteSheet' || !isGameSourceId(asset.id) || typeof asset.name !== 'string'
    || asset.runtime !== undefined || asset.editableImage !== undefined || asset.storage?.mode !== 'embedded'
    || !positiveInt(asset.width, GAME_TILE_ATLAS_MAX_SIDE) || !positiveInt(asset.height, GAME_TILE_ATLAS_MAX_SIDE)) {
    throw new Error('Choose an embedded PNG, JPEG, WebP or AVIF raster up to 4096 pixels per side.')
  }
  const payload = asset.url.slice(header.length)
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  if (payload.length % 4 !== 0 || payload.length * 3 / 4 - padding > GAME_TILE_ATLAS_MAX_BYTES || !base64.test(payload)) {
    throw new Error('The atlas image exceeds 1 MiB or contains invalid raster data.')
  }
  if (!positiveInt(atlas.columns, GAME_TILE_ATLAS_MAX_FRAMES) || !positiveInt(atlas.rows, GAME_TILE_ATLAS_MAX_FRAMES)
    || atlas.columns * atlas.rows > GAME_TILE_ATLAS_MAX_FRAMES || asset.width % atlas.columns !== 0 || asset.height % atlas.rows !== 0) {
    throw new Error('The image must divide evenly into the selected columns and rows, with at most 256 frames.')
  }
  if (!positiveInt(atlas.frameCount, atlas.columns * atlas.rows) || !Number.isFinite(atlas.fps) || atlas.fps < 1 || atlas.fps > 120) {
    throw new Error('Choose an in-grid frame count and a playback speed from 1 to 120 FPS.')
  }
  const texture = atlas.texture
  if (texture !== undefined && (!texture || !isGameSourceId(texture.assetId) || !Array.isArray(texture.frameIds)
    || texture.frameIds.length < 2 || texture.frameIds.length !== atlas.frameCount
    || Array.from(texture.frameIds).some(id => typeof id !== 'string' || !id.length || id.length > 128)
    || new Set(texture.frameIds).size !== texture.frameIds.length)) {
    throw new Error('Invalid Texture Edit atlas source or frame identities.')
  }
}

/** Admit grid and extent before allocating any cell buffers. */
export function assertGameTileMapDraft(draft: GameTileMapDraft): void {
  if (!isGameSourceName(draft.name)) throw new Error('Enter a TileMap name.')
  if (!positiveInt(draft.columns, GAME_TILE_MAP_MAX_GRID_SIDE) || !positiveInt(draft.rows, GAME_TILE_MAP_MAX_GRID_SIDE)) {
    throw new Error('Choose between 1 and 64 columns and rows.')
  }
  if (!positiveInt(draft.cellWidth, GAME_TILE_MAP_MAX_CELL_SIDE) || !positiveInt(draft.cellHeight, GAME_TILE_MAP_MAX_CELL_SIDE)
    || draft.columns * draft.cellWidth > GAME_TILE_MAP_MAX_SIDE || draft.rows * draft.cellHeight > GAME_TILE_MAP_MAX_SIDE) {
    throw new Error('Use whole cell sizes from 1 to 512, with a TileMap span of at most 4096 units per side.')
  }
  if (!Number.isFinite(draft.x) || !Number.isFinite(draft.y) || Math.abs(draft.x) > 1e6 || Math.abs(draft.y) > 1e6) {
    throw new Error('TileMap origin must be within ±1,000,000 design units.')
  }
}

/** Require a resolved Tileset and validate visual and collision cells jointly. */
export function assertGameTileMap(map: GameTileMapV1, atlas?: GameTileAtlasV1): void {
  if (map.version !== 1 || !isGameSourceId(map.id) || !isGameSourceId(map.atlasId)) throw new Error('Invalid TileMap identity.')
  assertGameTileMapDraft(map)
  if (!atlas || atlas.id !== map.atlasId || atlas.kind !== 'tileset') throw new Error(`TileMap ${map.name}: choose an available Tileset.`)
  const count = map.columns * map.rows
  if (!Array.isArray(map.tiles) || !Array.isArray(map.collision) || map.tiles.length !== count || map.collision.length !== count) {
    throw new Error(`TileMap ${map.name}: visual and collision arrays must match the grid.`)
  }
  for (let index = 0; index < count; index++) {
    const tile = map.tiles[index], solid = map.collision[index]
    if (!Number.isSafeInteger(tile) || tile < GAME_EMPTY_TILE || tile >= atlas.frameCount
      || typeof solid !== 'boolean' || (tile === GAME_EMPTY_TILE && solid)) {
      throw new Error(`TileMap ${map.name}: invalid visual or collision data at cell ${index % map.columns + 1}, ${Math.floor(index / map.columns) + 1}.`)
    }
  }
}

/** Validate an optional asset collection without adding defaults to older projects. */
export function assertGameTileAtlases(atlases?: readonly GameTileAtlasV1[]): ReadonlyMap<string, GameTileAtlasV1> {
  if (atlases === undefined) return new Map()
  assertUniqueGameSourceRecords(atlases, 128, 'Game tile atlas')
  for (const atlas of atlases) assertGameTileAtlas(atlas)
  return new Map(atlases.map(atlas => [atlas.id, atlas]))
}
