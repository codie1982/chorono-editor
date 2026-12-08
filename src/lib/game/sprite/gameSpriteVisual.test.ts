import { expect, it } from 'vitest'
import type { Asset } from '../../types'
import { makeApplyImageDocumentCmd } from '../../asset/imageDocument/sceneAdapter'
import { newImageDocument } from '../../asset/imageDocument'
import { emptyScene } from '../../defaults'
import type { GameComponent, GameProjectSourceV1, SceneEntity } from '../types'
import { resolveGameSpriteScenes } from './gameSpriteVisual'

/** Give independent Actors one image identity, one retained footprint and
 * distinct authored collision data. */
function textureUsers() {
  const visual = { id: 'visual', type: 'visual2d', compositionId: 'sprite_tile',
    sprite: { assetId: 'tile', width: 32, height: 24 } } satisfies GameComponent
  const actor = (id: string, x: number, size: number): SceneEntity => ({ id, name: id,
    transform: { x, y: 10, scaleX: 1, scaleY: 1, rotation: 0 }, components: [visual,
      { type: 'boxCollider2d', id: 'box', width: size, height: size },
      { type: 'trigger2d', id: 'sensor', width: size + 8, height: size + 4, priority: size }] })
  return [actor('Left', 20, 16), actor('Right', 70, 20)]
}

it('draws one updated asset for separate sprite Actors while keeping their Game source and fixed footprint', () => {
  const level = { id: 'level', name: 'Level', width: 100, height: 50, entities: textureUsers(), spawns: [], exits: [] }
  const game: GameProjectSourceV1 = { version: 1, games: [], definitions: [], levels: [level] }
  const original = JSON.parse(JSON.stringify(game))
  const asset: Asset = { id: 'tile', name: 'Tile', type: 'image', width: 32, height: 24, url: 'blob:version1' }
  const project = { ...emptyScene(), assets: [asset] }
  const edit = makeApplyImageDocumentCmd(project, newImageDocument(16, 40, 'Edited tile'), [], 'blob:version2', 10, { replaceId: 'tile' })
  expect(edit.assetId).toBe('tile')
  const revised = edit.command.execute(project)
  const before = resolveGameSpriteScenes(game, project.assets)
  const after = resolveGameSpriteScenes(game, revised.assets)
  expect(before.size).toBe(1)
  expect(after.size).toBe(1)
  expect(before.get('sprite_tile')?.assets[0].url).toBe('blob:version1')
  expect(after.get('sprite_tile')).toMatchObject({ composition: { width: 32, height: 24 },
    layers: [{ size: { width: 32, height: 24 }, image: { assetId: 'tile', objectFit: 'contain' } }],
    assets: [{ id: 'tile', width: 16, height: 40, url: 'blob:version2' }] })
  expect(after.get('sprite_tile')?.assets[0].editableImage).toBeUndefined()
  expect(game).toEqual(original)
  expect(resolveGameSpriteScenes(game, []).size).toBe(0)
})
