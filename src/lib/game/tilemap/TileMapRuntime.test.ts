import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { frameAtTime, frameRect } from '../../frameSequence/frameMath'
import { GAME_BEHAVIOR_WASM_URL } from '../behavior/wasm/artifact'
import { acquireGameWebPackage } from '../export/GameWebPackage'
import { createGameLevelSession } from '../runtime'
import type { GameProjectSourceV1 } from '../types'
import { newGameTileMap, paintGameTileCells, putGameTileAtlas, putGameTileMap, reimportGameTileAtlas } from './authoring'
import { gameTileMapVisualId } from './geometry'
import { resolveGameTileMapScenes } from './tileMapVisual'
import type { GameTileAtlasV1, GameTileMapV1 } from './types'

const raster = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGP4z8DwHwQBEPgD/U6VwW8AAAAASUVORK5CYII='
const replacement = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR4nGNg+A+EDP//AwAO+gP9Tfzk5AAAAABJRU5ErkJggg=='
const levelId = 'yard'
const mapId = 'wall'
const visualId = gameTileMapVisualId(levelId, mapId)

/** A moving body crosses a single tile column unless its collision is set. */
function fixture() {
  const atlas: GameTileAtlasV1 = { version: 1, id: 'stone', name: 'Stone', kind: 'tileset', revision: 1,
    columns: 2, rows: 1, frameCount: 2, fps: 12,
    asset: { id: 'stone-raster', name: 'stone.png', type: 'spriteSheet', storage: { mode: 'embedded' },
      url: raster, width: 2, height: 1 } }
  const map = newGameTileMap(atlas, { name: 'Wall', columns: 3, rows: 2, cellWidth: 8, cellHeight: 8, x: 16, y: 8 }, mapId)
  const project: GameProjectSourceV1 = { version: 1, definitions: [],
    games: [{ id: 'stone-game', name: 'Stone game', levelIds: [levelId], entryLevelId: levelId }],
    levels: [{ id: levelId, name: 'Yard', width: 96, height: 48, spawns: [], exits: [], entities: [{ id: 'walker', name: 'Walker',
      transform: { x: 8, y: 12, rotation: 0, scaleX: 1, scaleY: 1 },
      components: [{ id: 'control', type: 'player2d', speed: 600 }, { id: 'body', type: 'boxCollider2d', width: 4, height: 4 }],
    }] }],
  }
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Import Tileset', () => putGameTileAtlas(project, atlas)))
  const withMap = dispatchGameCommand(history, makeGameCommand('Create TileMap', source => putGameTileMap(source!, levelId, map)))
  return { atlas, map, withMap }
}

/** Render coordinates and actual runtime collision are sampled independently. */
function state(project: GameProjectSourceV1) {
  const scene = resolveGameTileMapScenes(project).get(visualId)
  const session = createGameLevelSession(project, levelId)
  const tileActor = session.frame.actors.find(actor => actor.id === visualId)
  session.input.press('KeyD')
  for (let i = 0; i < 4; i++) session.step()
  const playerX = session.frame.actors.find(actor => actor.isPlayer)?.x
  session.stop()
  return { scene, tileActor, playerX }
}

it('uses one tile origin and ordinal for Play art and collision through Reimport and Game Undo/Redo', () => {
  const { atlas, map, withMap } = fixture()
  const tiles = paintGameTileCells(map, 'visual', 'paint', [1, 4], 1)
  const wall = paintGameTileCells(tiles, 'collision', 'fill', [1], 0)
  const painted = dispatchGameCommand(withMap, makeGameCommand('Paint and mark tile wall', source => putGameTileMap(source!, levelId, wall, map)))
  const before = state(painted.gameWorkspace!.present!)
  expect(before.playerX).toBe(22)
  expect(before.tileActor).toMatchObject({ x: 28, y: 16, compositionId: visualId })
  const layers = before.scene!.layers
  expect(layers.map(layer => [layer.transform.x, layer.transform.y])).toEqual([[8, 0], [8, 8]])
  const sequence = layers[0].frameSequence!
  for (const time of [0, 20, 2900]) expect(frameAtTime(time, 0, sequence)).toBe(1)
  expect(frameRect(sequence.fixedFrame!, sequence)).toEqual({ sx: 1, sy: 0, sw: 1, sh: 1 })

  const reimported = dispatchGameCommand(painted, makeGameCommand('Reimport Tileset', source => reimportGameTileAtlas(source!, atlas.id,
    atlas.revision, { ...atlas.asset, id: 'incoming-raster', url: replacement })))
  const after = state(reimported.gameWorkspace!.present!)
  expect(after.scene!.assets[0]).toMatchObject({ id: atlas.asset.id, url: replacement })
  expect(after.scene!.layers).toEqual(layers)
  expect(after.playerX).toBe(before.playerX)
  const backToOldRaster = state(stepGameHistory(reimported, 'undo').gameWorkspace!.present!)
  expect(backToOldRaster.scene!.assets[0].url).toBe(raster)
  expect(backToOldRaster.playerX).toBe(22)

  const erased = paintGameTileCells(wall, 'visual', 'erase', [1], 0)
  const afterErase = dispatchGameCommand(reimported, makeGameCommand('Erase tile', source => putGameTileMap(source!, levelId, erased, wall)))
  expect(state(afterErase.gameWorkspace!.present!)).toMatchObject({ playerX: 48 })
  expect(state(afterErase.gameWorkspace!.present!).scene!.layers.map(layer => layer.id)).toEqual(['tile-4'])
  const restored = stepGameHistory(afterErase, 'undo')
  expect(state(restored.gameWorkspace!.present!)).toMatchObject({ playerX: 22 })
  expect(state(restored.gameWorkspace!.present!).scene!.layers).toEqual(layers)
  expect(state(stepGameHistory(restored, 'redo').gameWorkspace!.present!).playerX).toBe(48)
})

it('packages referenced Tileset bytes once, reconstructing both the map and the solids from its level snapshot', async () => {
  const { atlas, map, withMap } = fixture()
  const wall: GameTileMapV1 = { ...map, tiles: [-1, 1, -1, -1, 1, -1], collision: [false, true, false, false, true, false] }
  const placed = putGameTileMap(withMap.gameWorkspace!.present!, levelId, wall, map)
  const project = putGameTileAtlas(placed, { ...atlas, id: 'unreferenced-sheet', kind: 'sprite-sheet' })
  const wasm = readFileSync('public/game/chorono-behavior.wasm')
  const contents = await acquireGameWebPackage(project, { gameId: 'stone-game' }, new Map(), {
    fetch: async url => new Response(url === GAME_BEHAVIOR_WASM_URL ? wasm : 'runtime'),
  })
  try {
    const files = unzipSync(new Uint8Array(await contents.lease.value.arrayBuffer()))
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']))
    const exported = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(manifest.runtimeVersion).toBe(26)
    expect(exported.project.tileAtlases).toEqual([atlas])
    expect(exported.project.levels[0].tileMaps).toEqual([wall])
    expect(exported.project.levels[0].entities.map((actor: { id: string }) => actor.id)).toEqual(['walker'])
    expect(exported.visuals).toEqual([])
    expect(state(exported.project).playerX).toBe(22)
    expect(state(exported.project).scene!.layers).toHaveLength(2)
  } finally { contents.lease.release() }
})
