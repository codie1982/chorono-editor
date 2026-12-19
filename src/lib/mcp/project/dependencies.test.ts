import { expect, it } from 'vitest'
import { emptyScene, newImageLayer } from '../../defaults'
import { activateProject2DScene } from '../../editor/session/Project2DWorkspace'
import { initHistory } from '../../editor/history'
import { makeRemoveUnusedAssetsCmd } from '../../editor/commands-project-assets'
import { imageDocumentFromAsset } from '../../asset/imageDocument/sceneAdapter'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { readDependencies } from './dependencies'

const assets = ['cloth', 'dust', 'paper'].map(id => ({ id, name: id, type: 'image' as const, url: 'blob:secret', width: 8, height: 8 }))

it('protects inactive canvas layers, editable image sources, and backgrounds', () => {
  const scene = emptyScene()
  const { document, assets: pixels } = imageDocumentFromAsset(assets[1], assets)
  scene.assets = [assets[0], { ...assets[1], editableImage: document }, assets[2], ...pixels]
  scene.layers = [newImageLayer('cloth')]
  scene.composition.backgroundFill = { type: 'none', disabledType: 'image', image: { version: 1, assetId: 'paper' } }
  const history = activateProject2DScene(initHistory(scene), 'next', { name: 'Other' })
  const usage = (assetId: string) => readDependencies(history, { assetId }).consumers
  expect(usage('cloth')).toMatchObject([{ kind: 'layer', sceneId: 'main', inactive: true, assetIds: ['cloth'] }])
  expect(usage('paper')).toMatchObject([{ kind: 'background' }])
  expect(usage(pixels[0].id)?.[0]).toMatchObject({ kind: 'image', id: 'dust' })
  expect(readDependencies(history, { unusedOnly: true }).assets?.map(a => a.id)).toEqual(['dust'])
  const command = makeRemoveUnusedAssetsCmd(history, ['dust'])
  expect(() => command.execute({ ...history.present })).toThrow('changed')
  expect(() => makeRemoveUnusedAssetsCmd(history, ['dust', 'cloth'])).toThrow('used')
  expect(() => makeRemoveUnusedAssetsCmd(history, ['ghost'])).toThrow('existing')
})

it('pages without URLs, rejects mixed removal and restores membership, order and IDs with one Undo', async () => {
  const bridge = fakeEditor()
  const editor = bridge.host.editor
  const collection = { id: 'folder', name: 'Folder', assetIds: ['dust', 'paper'] }
  Object.assign(editor.getScene(), { assets, layers: [newImageLayer('cloth')], assetCollections: [collection] })
  editor.getCommittedHistory = () => initHistory(editor.getScene())
  const remove = (assetIds: string[]) => bridge.call('edit_project_assets', { edit: { operation: 'remove', assetIds } })
  try {
    const page = await bridge.rawCall('get_project_dependencies', { offset: 1, limit: 1, unusedOnly: true })
    expect(page).toMatchObject({ total: 2, assets: [{ id: 'paper' }] })
    expect(JSON.stringify(page)).not.toContain('blob:')
    await expect(remove(['dust', 'cloth'])).rejects.toThrow('used')
    expect(bridge.historyLength()).toBe(0)
    await remove(['dust', 'paper'])
    expect(editor.getScene().assets.map(a => a.id)).toEqual(['cloth'])
    expect(editor.getScene().assetCollections?.[0].assetIds).toEqual([])
    await bridge.call('undo')
    expect(editor.getScene().assets).toEqual(assets)
    expect(editor.getScene().assetCollections).toEqual([collection])
  } finally { await bridge.close() }
})
