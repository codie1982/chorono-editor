import { expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import type { Asset } from '../types'
import { modelDefaults } from '../model3d/source/modelDefaults'
import { withModelContent } from '../model3d/content/modelContent'
import type { ModelInventory } from '../model3d/content/types'
import { makeReimportAssetCmd } from './commands-reimport-asset'
import { withProjectReimportedAssets } from './session/Project2DWorkspace'

it('preserves an image ID and the old version while sharing the explicitly refreshed bytes', () => {
  const old: Asset = { id: 'photo', type: 'image', name: 'Title.png', url: 'blob:old', width: 30, height: 22, metadata: { tags: ['gate'] } }
  const fresh = { ...old, id: 'imported', name: 'New.png', url: 'blob:new', width: 55, metadata: { tags: [] } }
  const scene = { ...emptyScene(), assets: [old] }
  const command = makeReimportAssetCmd(scene, old, fresh)
  const next = command.execute(scene)
  expect(next.assets[0]).toMatchObject({ id: 'photo', name: 'Title.png', url: 'blob:new', width: 55, metadata: { tags: ['gate'] } })
  expect(command.undo(next)).toBe(scene)
  expect(withProjectReimportedAssets(scene, next.assets).assets[0]).toBe(next.assets[0])
  expect(withProjectReimportedAssets(next, scene.assets).assets[0]).toBe(old)
  expect(() => command.execute({ ...scene })).toThrow(/changed/)
  expect(() => makeReimportAssetCmd(scene, old, { ...fresh, type: 'audio' })).toThrow()
})

it('updates an imported 3D revision atomically and refuses an edited incompatible Modeling source', () => {
  const asset: Asset = { id: 'mesh', type: 'model3d', name: 'Model.gltf', url: 'blob:one' }
  const before: ModelInventory = { revision: 'a'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
  const after = { ...before, revision: 'b'.repeat(64) }
  const owner = { id: 'model-scene', name: 'Model', model3d: withModelContent(modelDefaults(asset.id), before) }
  owner.model3d.content!.instances.primary.position.x = 12
  const scene = { ...emptyScene(), assets: [asset], projectModelScenes: [owner] }
  const result = makeReimportAssetCmd(scene, asset, { ...asset, id: 'new-mesh', url: 'blob:two' }, { before, after }).execute(scene)
  expect(result.assets[0].id).toBe(asset.id)
  expect(result.projectModelScenes?.[0].model3d.content?.instances.primary).toMatchObject({ revision: after.revision, position: { x: 12 } })
  owner.model3d.content!.instances.primary.calibration = { revision: before.revision, metersPerNormalizedUnit: 2 }
  expect(() => makeReimportAssetCmd(scene, asset, { ...asset, url: 'blob:invalid' }, { before, after })).toThrow(/revision-bound edits/)
  expect(scene.assets[0].url).toBe('blob:one')
})
