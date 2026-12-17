import { afterEach, expect, it, vi } from 'vitest'
import { emptyScene, newImageLayer } from '../../defaults'
import type { Asset, ChronoScene } from '../../types'
import { initHistory, pushHistory, undoHistory } from '../../editor/history'
import { activateProject2DScene, duplicateProject2DScene } from '../../editor/session/Project2DWorkspace'
import { makeReimportAssetCmd } from '../../editor/commands-reimport-asset'
import { imageDocumentFromAsset } from '../../asset/imageDocument/sceneAdapter'
import { makeDeleteGalleryImageCmd } from '../../asset/imageDocument/galleryCommands'
import { modelDefaults } from '../../model3d/source/modelDefaults'
import { importManager } from '../../import/initImportPipeline'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { SourceDocumentTracker } from '../source/SourceDocument'
import { inspectProjectAsset, replacementFile } from './assets'
import { validateToolCall } from '../catalog'

afterEach(() => vi.restoreAllMocks())
const texture: Asset = { id: 'cloth', type: 'image', name: 'Cloth', url: 'blob:old', width: 8, height: 4 }
const fresh: Asset = { ...texture, id: 'new', url: 'blob:new', width: 12 }
const bytes = { assetId: texture.id, name: 'shirt.png', mimeType: 'image/png', data: 'AA==' }

/** Test the real import handoff after a bounded decoder delivers a new image.
 * Native decoding of valid and damaged files runs separately in Electron. */
function stageImage(onDecode?: () => void) {
  return vi.spyOn(importManager, 'importFile').mockImplementationOnce(async () => {
    onDecode?.()
    return { id: 'png', source: { kind: 'file', value: bytes.name, timestamp: 0 }, format: 'image/png', kind: 'asset',
      assets: [fresh], layers: [], groups: [], tracks: [], timelines: [], commands: [],
      warnings: [], errors: [], unsupportedFeatures: [], report: {
        title: 'Image', sourceFileName: bytes.name, format: 'image/png',
        created: { assets: 1, layers: 0, groups: 0, tracks: 0, compositions: 0 },
        warnings: [], errors: [], unsupportedFeatures: [], suggestions: [], durationMs: 0,
      } }
  })
}

it('finds a shared texture in two scenes, a copy and a model and keeps the references on refresh and undo', () => {
  const scene: ChronoScene = { ...emptyScene(), layers: [newImageLayer('cloth')], assets: [texture],
    projectModelScenes: [{ id: 'model', name: 'Ada', model3d: { ...modelDefaults('mesh'),
      textureSets: { version: 1, sets: [{ id: 'texture_1', uvChannelId: 'uv_source0', resolution: [512, 512],
        assignment: { kind: 'imported', instanceId: 'primary', revision: 'a'.repeat(64), nodeId: 'n0', meshId: 'g0', slotId: 'p0' },
        images: { map: 'cloth' } }] } } }] }
  const second = activateProject2DScene(initHistory(scene), 'second', { name: 'Shot 2' })
  const two = pushHistory(second, { ...second.present, layers: [newImageLayer('cloth')] })
  const history = { ...two, workspace2D: duplicateProject2DScene(two, 'main', 'copy') }
  const first = inspectProjectAsset(history, 'cloth')
  expect(first.scenes2D.map(item => item.id)).toEqual(['main', 'copy', 'second'])
  expect(first.models3D).toEqual(['model'])
  expect(first.referenced).toBe(true)
  expect(() => makeDeleteGalleryImageCmd({ ...scene, layers: [] }, 'cloth')).toThrow('used')
  const command = makeReimportAssetCmd(history.present, texture, fresh)
  const next = pushHistory(history, command.execute(history.present))
  const updated = inspectProjectAsset(next, 'cloth')
  expect(updated.sourceRevision).not.toBe(first.sourceRevision)
  expect(updated.scenes2D).toEqual(first.scenes2D)
  expect(updated.models3D).toEqual(first.models3D)
  for (const id of ['main', 'copy', 'second']) {
    const changed = activateProject2DScene(next, id)
    expect(changed.present.assets[0]).toMatchObject({ id: 'cloth', url: 'blob:new' })
    expect(changed.present.layers[0].image?.assetId).toBe('cloth')
    expect(activateProject2DScene(undoHistory(next), id).present.assets[0]).toBe(texture)
  }
  expect(() => replacementFile(next, { ...bytes, sourceRevision: first.sourceRevision })).toThrow('Asset changed')
})

it('protects the internal bitmap of a layered document and hides uncommitted source bytes', () => {
  const { document, assets } = imageDocumentFromAsset(texture, [texture])
  const history = initHistory({ ...emptyScene(), assets: [...assets, { ...texture, editableImage: document }] })
  const usage = inspectProjectAsset(history, assets[0].id)
  expect(usage.imageDocuments).toEqual(['cloth'])
  expect(usage.referenced).toBe(true)
  expect(JSON.stringify(usage)).not.toContain(texture.url)
  expect(() => replacementFile(history, { ...bytes, assetId: assets[0].id, sourceRevision: usage.sourceRevision }))
    .toThrow('document dependency')
  expect(() => inspectProjectAsset(history, 'missing')).toThrow('Unknown project asset')
})

it('reviews a source, publishes one reimport through the broker, and rejects stale and malformed replacements', async () => {
  const bridge = fakeEditor()
  const editor = bridge.host.editor
  bridge.replaceDocument({ ...emptyScene(), assets: [texture], layers: [newImageLayer('cloth')] })
  editor.getCommittedHistory = () => initHistory(editor.getScene())
  try {
    const review = await bridge.rawCall('get_project_asset_usage', { assetId: 'cloth' })
    expect(review.readToken).toBeUndefined()
    const args = { ...bytes, sourceRevision: review.sourceRevision }
    const importer = stageImage()
    const result = await bridge.call('reimport_asset', args)
    expect(result.assetId).toBe('cloth')
    expect(result.sourceRevision).not.toBe(review.sourceRevision)
    expect(editor.getScene().assets[0].url).toBe(fresh.url)
    await expect(bridge.call('reimport_asset', args)).rejects.toThrow('Asset changed')
    expect(importer).toHaveBeenCalledTimes(1)
    expect(bridge.historyLength()).toBe(1)
    await bridge.call('undo')
    expect(editor.getScene().assets[0].url).toBe(texture.url)
    await expect(bridge.call('reimport_asset', { ...args, data: '!!!' })).rejects.toThrow()
    expect(bridge.historyLength()).toBe(0)
    await bridge.call('redo')
    expect(editor.getScene().assets[0].url).toBe(fresh.url)
    for (const name of ['/path/test.png', '..\\test.png']) {
      await expect(validateToolCall('reimport_asset', { ...args, name, readToken: '0'.repeat(64), expectedRevision: 0 })).rejects.toThrow('Invalid arguments')
    }
  } finally { await bridge.close() }
})

it('discards a decoded replacement if the artist opens an editor before publication', async () => {
  const bridge = fakeEditor(), tracker = new SourceDocumentTracker()
  tracker.update('main', null)
  bridge.host.getSourceDocument = () => tracker.read()
  const editor = bridge.host.editor
  bridge.replaceDocument({ ...emptyScene(), assets: [texture] })
  editor.getCommittedHistory = () => initHistory(editor.getScene())
  try {
    const { sourceRevision } = await bridge.rawCall('get_project_asset_usage', { assetId: 'cloth' })
    stageImage(() => tracker.update('main', { kind: 'image', targetId: 'cloth' }))
    await expect(bridge.call('reimport_asset', { ...bytes, sourceRevision })).rejects.toMatchObject({ code: 'SOURCE_DRAFT_ACTIVE' })
    expect(editor.getScene().assets[0]).toBe(texture)
    expect(bridge.historyLength()).toBe(0)
  } finally { await bridge.close() }
})
