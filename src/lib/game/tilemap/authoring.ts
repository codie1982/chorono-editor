import { withGameLibraryFolder } from '../libraryFolders'
import type { GameProjectSourceV1 } from '../types'
import { GAME_EMPTY_TILE, GAME_TILE_ATLAS_MAX_FRAMES, type GameTileAtlasImage, type GameTileAtlasV1, type GameTileMapDraft,
  type GameTileMapV1, type GameTilePaintLayer, type GameTilePaintTool } from './types'
import { assertGameTileAtlas, assertGameTileMap, assertGameTileMapDraft } from './validation'

/** Publish a new atlas, or replace only the explicitly observed source revision.
 * The image and grid become visible through a single Game history command. */
export function putGameTileAtlas(source: GameProjectSourceV1, atlas: GameTileAtlasV1, expectedRevision?: number,
  folder?: string): GameProjectSourceV1 {
  const atlases = source.tileAtlases ?? []
  const previous = atlases.find(item => item.id === atlas.id)
  if (previous?.revision !== expectedRevision) throw new Error('The atlas changed. Reopen its current revision.')
  const next = { ...atlas, revision: previous ? previous.revision + 1 : 1 }
  assertGameTileAtlas(next)
  for (const level of source.levels) for (const map of level.tileMaps ?? []) {
    if (map.atlasId === next.id) assertGameTileMap(map, next)
  }
  return withGameLibraryFolder({ ...source, tileAtlases: previous ? atlases.map(item => item === previous ? next : item) : [...atlases, next] },
    'tile-atlas', atlas.id, folder)
}

/** Replace the raster under the same atlas and Asset IDs. An incompatible or
 * stale candidate leaves the source, visuals and collision data untouched. */
export function reimportGameTileAtlas(source: GameProjectSourceV1, atlasId: string, expectedRevision: number,
  asset: GameTileAtlasImage): GameProjectSourceV1 {
  const current = source.tileAtlases?.find(item => item.id === atlasId)
  if (!current || current.revision !== expectedRevision) throw new Error('The atlas changed. Reopen its current revision.')
  if (current.texture) throw new Error('Refresh the atlas from its linked Texture Edit source.')
  return putGameTileAtlas(source, { ...current, asset: { ...asset, id: current.asset.id } }, expectedRevision)
}

/** Create an empty orthogonal grid after checking its limits. */
export function newGameTileMap(atlas: GameTileAtlasV1, draft: GameTileMapDraft, id: string): GameTileMapV1 {
  assertGameTileMapDraft(draft)
  const count = draft.columns * draft.rows
  const map: GameTileMapV1 = { ...draft, version: 1, id, atlasId: atlas.id,
    tiles: new Array<number>(count).fill(GAME_EMPTY_TILE), collision: new Array<boolean>(count).fill(false) }
  assertGameTileMap(map, atlas)
  return map
}

/** Publish detached cell edits through one Level source command. An editor
 * stroke captures the exact map it started on so it cannot overwrite Undo,
 * a later stroke or a changed document. */
export function putGameTileMap(source: GameProjectSourceV1, levelId: string, map: GameTileMapV1,
  expected?: GameTileMapV1): GameProjectSourceV1 {
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error('The TileMap Level is missing.')
  const maps = level.tileMaps ?? []
  const previous = maps.find(item => item.id === map.id)
  if (previous !== expected) throw new Error('The TileMap changed. Start a new edit.')
  if (map === previous) return source
  assertGameTileMap(map, source.tileAtlases?.find(item => item.id === map.atlasId))
  const next = { ...level, tileMaps: previous ? maps.map(item => item === previous ? map : item) : [...maps, map] }
  return { ...source, levels: source.levels.map(item => item === level ? next : item) }
}

/** Walk the connected region using 4-neighbor adjacency. The paint predicate
 * owns the layer's eligibility, including occupied-only collision painting. */
function floodCells(map: GameTileMapV1, start: number, matches: (index: number) => boolean): readonly number[] {
  const seen = new Uint8Array(map.tiles.length)
  const pending = [start]
  seen[start] = 1
  const visit = (index: number) => {
    if (!seen[index] && matches(index)) { seen[index] = 1; pending.push(index) }
  }
  for (let head = 0; head < pending.length; head++) {
    const index = pending[head], column = index % map.columns
    if (column > 0) visit(index - 1)
    if (column + 1 < map.columns) visit(index + 1)
    if (index >= map.columns) visit(index - map.columns)
    if (index + map.columns < map.tiles.length) visit(index + map.columns)
  }
  return pending
}

/** Compute a single immutable stroke. Replacing a tile keeps its authored
 * solid value. Erasing a tile clears its collision in the same snapshot. Fill
 * uses the first edited cell and never crosses diagonals. */
export function paintGameTileCells(map: GameTileMapV1, layer: GameTilePaintLayer, tool: GameTilePaintTool,
  cells: readonly number[], frame: number): GameTileMapV1 {
  if (layer === 'visual' && tool !== 'erase' && (!Number.isSafeInteger(frame) || frame < 0 || frame >= GAME_TILE_ATLAS_MAX_FRAMES)) {
    throw new Error('Choose an available tile frame.')
  }
  const valid = cells.filter(index => Number.isSafeInteger(index) && index >= 0 && index < map.tiles.length
    && (layer === 'visual' || map.tiles[index] !== GAME_EMPTY_TILE))
  if (!valid.length) return map
  const start = valid[0]
  const indices = tool === 'fill' ? floodCells(map, start, index => layer === 'visual'
    ? map.tiles[index] === map.tiles[start] : map.tiles[index] !== GAME_EMPTY_TILE && map.collision[index] === map.collision[start]) : valid
  if (layer === 'collision') {
    const solid = tool !== 'erase'
    if (indices.every(index => map.collision[index] === solid)) return map
    const collision = [...map.collision]
    for (const index of indices) collision[index] = solid
    return { ...map, collision }
  }
  const tile = tool === 'erase' ? GAME_EMPTY_TILE : frame
  if (indices.every(index => map.tiles[index] === tile)) return map
  const tiles = [...map.tiles]
  for (const index of indices) tiles[index] = tile
  if (tile !== GAME_EMPTY_TILE) return { ...map, tiles }
  const collision = [...map.collision]
  for (const index of indices) collision[index] = false
  return { ...map, tiles, collision }
}
