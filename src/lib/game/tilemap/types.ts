import type { Asset } from '../../types/media'

export const GAME_TILE_ATLAS_MAX_BYTES = 1024 ** 2
export const GAME_TILE_ATLAS_MAX_SIDE = 4096
export const GAME_TILE_ATLAS_MAX_FRAMES = 256
export const GAME_TILE_MAP_MAX_GRID_SIDE = 64
export const GAME_TILE_MAP_MAX_CELL_SIDE = 512
export const GAME_TILE_MAP_MAX_SIDE = 4096
export const GAME_EMPTY_TILE = -1

export type GameTileAtlasKind = 'sprite-sheet' | 'tileset'
export type GameTileAtlasImage = Asset & { width: number; height: number }

/** Versioned raster and grid with stable row-major frame ordinals. Pixels
 * belong to this Game atlas revision and use the shared Asset representation. */
export interface GameTileAtlasV1 {
  readonly version: 1
  readonly id: string
  readonly name: string
  readonly kind: GameTileAtlasKind
  readonly revision: number
  readonly asset: GameTileAtlasImage
  readonly columns: number
  readonly rows: number
  readonly frameCount: number
  readonly fps: number
  /** Editable project source for an explicitly refreshed portable atlas.
   * The saved order lets refresh reject changes to existing frame ordinals. */
  readonly texture?: { readonly assetId: string; readonly frameIds: readonly string[] }
}

/** An orthogonal Level map. Position is its upper-left in design units.
 * Visual and solid arrays use the same row-major cell index. A solid cell
 * requires a visible tile. Empty cells use -1. */
export interface GameTileMapV1 {
  readonly version: 1
  readonly id: string
  readonly name: string
  readonly atlasId: string
  readonly columns: number
  readonly rows: number
  readonly cellWidth: number
  readonly cellHeight: number
  readonly x: number
  readonly y: number
  readonly tiles: readonly number[]
  readonly collision: readonly boolean[]
}

export type GameTileMapDraft = Pick<GameTileMapV1, 'name' | 'columns' | 'rows' | 'cellWidth' | 'cellHeight' | 'x' | 'y'>
export type GameTilePaintLayer = 'visual' | 'collision'
export type GameTilePaintTool = 'paint' | 'erase' | 'fill'
