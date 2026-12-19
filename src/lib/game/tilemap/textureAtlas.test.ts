import { expect, it } from 'vitest'
import { editImageDocument, newImageDocument } from '../../asset/imageDocument/operations'
import { makeApplyImageDocumentCmd } from '../../asset/imageDocument/sceneAdapter'
import { assetSourcePool } from '../../asset/sources'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import type { Asset } from '../../types/media'
import type { GameProjectSourceV1 } from '../types'
import { assertGameProject } from '../validation'
import { newGameTileMap, paintGameTileCells, putGameTileAtlas, putGameTileMap, reimportGameTileAtlas } from './authoring'
import { gameTileCollisionRects } from './geometry'
import { acquireGameTextureAtlas, canUseTextureAtlas, textureAtlasIssue } from './textureAtlas'

const original = 'data:image/png;base64,AQID'
const refreshed = 'data:image/png;base64,AgME'

/** Create the same project asset published by Texture Edit, with one unused
 * cell in the exported 2 × 2 sheet and a non-default Sprite rate. */
function texture(): Asset {
  let document = newImageDocument(16, 12, 'Stone tile Sprite')
  document = editImageDocument(document, { kind: 'addFrame' })
  document = editImageDocument(document, { kind: 'addFrame' })
  document = { ...document, fps: 18 }
  const scene = emptyScene()
  const result = makeApplyImageDocumentCmd(scene, document, [], original, 3)
  return result.command.execute(scene).assets[0]
}

it('uses the Texture sheet, frame order and rate through one committed asset', async () => {
  const asset = texture()
  expect(canUseTextureAtlas(asset)).toBe(true)
  expect(canUseTextureAtlas({ ...asset, editableImage: undefined })).toBe(false)
  expect(await acquireGameTextureAtlas(asset, 'sprite-sheet')).toMatchObject({
    columns: 2, rows: 2, frameCount: 3, fps: 18, name: asset.name,
    texture: { assetId: asset.id, frameIds: asset.editableImage!.frames },
    asset: { url: original, width: 32, height: 24, storage: { mode: 'embedded' } },
  })
})

it('refreshes from the pinned Texture revision without moving tiles or their collision', async () => {
  const asset = texture()
  const atlas = await acquireGameTextureAtlas(asset, 'tileset')
  expect(await acquireGameTextureAtlas(asset, 'tileset', atlas)).toBe(atlas)
  const map = paintGameTileCells(paintGameTileCells(newGameTileMap(atlas,
    { name: 'Stone wall', columns: 2, rows: 1, cellWidth: 16, cellHeight: 12, x: 32, y: 48 }, 'wall'),
  'visual', 'paint', [0, 1], 2), 'collision', 'paint', [1], 0)
  const initial: GameProjectSourceV1 = { version: 1, definitions: [], games: [], levels: [
    { id: 'court', name: 'Court', width: 128, height: 128, entities: [], exits: [], spawns: [] },
  ] }
  const project = putGameTileMap(putGameTileAtlas(initial, atlas), 'court', map)
  let history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Seed Texture TileMap', () => project))
  const lease = assetSourcePool.create(new Blob([new Uint8Array([2, 3, 4])], { type: 'image/png' }))
  let candidate
  try {
    candidate = await acquireGameTextureAtlas({ ...asset, url: lease.url }, 'tileset', atlas)
  } finally { lease.release() }
  expect(candidate).toMatchObject({ id: atlas.id, revision: 1, asset: { id: atlas.asset.id, url: refreshed } })
  history = dispatchGameCommand(history, makeGameCommand('Refresh Texture', current => putGameTileAtlas(current!, candidate, atlas.revision)))
  const committed = history.gameWorkspace!.present!
  expect(committed.tileAtlases![0]).toMatchObject({ revision: 2, asset: { url: refreshed } })
  expect(committed.levels[0].tileMaps![0]).toBe(map)
  expect(gameTileCollisionRects(map)).toEqual([{ index: 1, x: 56, y: 54, width: 16, height: 12 }])
  expect(() => assertGameProject(JSON.parse(JSON.stringify(committed)))).not.toThrow()
  expect(() => reimportGameTileAtlas(project, atlas.id, atlas.revision, candidate.asset)).toThrow(/linked Texture Edit/)
  history = stepGameHistory(history, 'undo')
  expect(history.gameWorkspace!.present).toBe(project)
  history = stepGameHistory(history, 'redo')
  expect(history.gameWorkspace!.present).toBe(committed)
  await expect(acquireGameTextureAtlas({ ...asset, editableImage: { ...asset.editableImage!,
    frames: [...asset.editableImage!.frames].reverse() } }, 'tileset', atlas)).rejects.toThrow(/frame order or layout changed/)
})

it('reports the same reason for a held sprite in the picker and importer', async () => {
  const asset = texture(), doc = asset.editableImage!
  const held = { ...asset, editableImage: { ...doc, frameHolds: { [doc.frames[1]]: 2 } } }
  expect(canUseTextureAtlas(held)).toBe(false)
  expect(textureAtlasIssue(held)).toMatch(/one tick/)
  await expect(acquireGameTextureAtlas(held, 'tileset')).rejects.toThrow(textureAtlasIssue(held))
  expect(canUseTextureAtlas({ ...asset, width: 1 })).toBe(false)
})
