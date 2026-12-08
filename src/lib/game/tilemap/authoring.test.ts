import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import type { GameProjectSourceV1 } from '../types'
import { assertGameProject } from '../validation'
import { newGameTileMap, paintGameTileCells, putGameTileAtlas, putGameTileMap, reimportGameTileAtlas } from './authoring'
import { gameTileCollisionRects } from './geometry'
import type { GameTileAtlasV1 } from './types'

const atlas: GameTileAtlasV1 = { version: 1, id: 'atlas', kind: 'tileset', name: 'Blocks', revision: 1,
  columns: 2, rows: 1, frameCount: 2, fps: 12,
  asset: { id: 'raster', name: 'raster.png', type: 'spriteSheet', width: 64, height: 32, url: 'data:image/png;base64,AQID',
    storage: { mode: 'embedded' } } }
const draft = { name: 'Walls', columns: 3, rows: 3, cellWidth: 16, cellHeight: 20, x: 40, y: 60 }

it('fills four-connected regions and removes a solid cell with its visual tile', () => {
  const empty = newGameTileMap(atlas, draft, 'wall')
  const diagonal = paintGameTileCells(empty, 'visual', 'paint', [1, 3], 0)
  const firstFill = paintGameTileCells(diagonal, 'visual', 'fill', [0], 1)
  expect(firstFill.tiles).toEqual([1, 0, -1, 0, -1, -1, -1, -1, -1])
  const whole = paintGameTileCells(firstFill, 'visual', 'fill', [8], 1)
  expect(whole.tiles).toEqual([1, 0, 1, 0, 1, 1, 1, 1, 1])
  const marked = paintGameTileCells(whole, 'collision', 'paint', [0, 1, 3, 4, 8], 0)
  expect(gameTileCollisionRects(marked)).toEqual([
    { index: 0, x: 56, y: 80, width: 32, height: 40 }, { index: 8, x: 80, y: 110, width: 16, height: 20 },
  ])
  const erased = paintGameTileCells(marked, 'visual', 'erase', [0], 0)
  expect(erased.tiles[0]).toBe(-1)
  expect(erased.collision[0]).toBe(false)
  expect(gameTileCollisionRects(erased)).toEqual([
    { index: 1, x: 64, y: 70, width: 16, height: 20 }, { index: 3, x: 56, y: 90, width: 32, height: 20 },
    { index: 8, x: 80, y: 110, width: 16, height: 20 },
  ])
  expect(paintGameTileCells(erased, 'collision', 'paint', [0], 0)).toBe(erased)
})

it('uses one Game history for a raster revision and for joint visual/collision edits', () => {
  const source: GameProjectSourceV1 = { version: 1, definitions: [], games: [], levels: [
    { id: 'court', name: 'Court', width: 144, height: 144, entities: [], exits: [], spawns: [] },
  ] }
  let history = initHistory(emptyScene())
  const commit = (label: string, command: (project: GameProjectSourceV1) => GameProjectSourceV1) => {
    history = dispatchGameCommand(history, makeGameCommand(label, current => command(current ?? source)))
  }
  commit('Import tileset', current => putGameTileAtlas(current, atlas))
  const base = newGameTileMap(atlas, draft, 'wall')
  const painted = paintGameTileCells(paintGameTileCells(base, 'visual', 'paint', [0, 1], 1), 'collision', 'paint', [0], 0)
  commit('Save map', current => putGameTileMap(current, 'court', painted))
  const original = history.gameWorkspace!.present!
  const candidate = { ...atlas.asset, url: 'data:image/png;base64,AgME', width: 128, height: 64 }
  expect(() => reimportGameTileAtlas(original, atlas.id, 1, { ...candidate, width: 127 })).toThrow(/divide evenly/)
  commit('Reimport tileset', current => reimportGameTileAtlas(current, atlas.id, 1, candidate))
  const refreshed = history.gameWorkspace!.present!
  expect(refreshed.tileAtlases?.[0]).toMatchObject({ revision: 2, asset: { id: 'raster', width: 128, height: 64, url: candidate.url } })
  expect(refreshed.levels[0].tileMaps?.[0]).toBe(painted)
  expect(() => reimportGameTileAtlas(refreshed, atlas.id, 1, atlas.asset)).toThrow(/changed/)
  history = stepGameHistory(history, 'undo')
  expect(history.gameWorkspace!.present).toBe(original)
  history = stepGameHistory(history, 'redo')
  expect(history.gameWorkspace!.present).toBe(refreshed)
  const erased = paintGameTileCells(painted, 'visual', 'erase', [0], 0)
  commit('Erase tile', current => putGameTileMap(current, 'court', erased, painted))
  expect(gameTileCollisionRects(history.gameWorkspace!.present!.levels[0].tileMaps![0])).toEqual([])
  history = stepGameHistory(history, 'undo')
  const restored = history.gameWorkspace!.present!
  expect(restored.levels[0].tileMaps?.[0]).toEqual(painted)
  const reopened: unknown = JSON.parse(JSON.stringify(restored))
  expect(() => assertGameProject(reopened)).not.toThrow()
})
