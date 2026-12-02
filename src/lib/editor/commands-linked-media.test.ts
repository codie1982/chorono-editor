import { describe, expect, it } from 'vitest'
import { emptyScene, newAudioLayer, newImageLayer, newRectLayer, newTextLayer, newTimeline, newVideoLayer } from '../defaults'
import { newImageDocument } from '../asset/imageDocument'
import type { Asset } from '../types'
import { makeDeleteLayersWithMediaCmd, planLayerMediaDeletion } from './commands-linked-media'
import { initHistory } from './history'
import { activateProject2DScene } from './session/Project2DWorkspace'

/** Inventory entries suffice for reference tests, with no decoding or files. */
function media(id: string, type: Asset['type'] = 'image'): Asset {
  return { id, type, name: id, url: `memory:${id}` }
}

/** Attach image paint using the same serialized asset ID as Quick Appearance. */
function painted(assetId: string) {
  const layer = newRectLayer()
  return { ...layer, style: { ...layer.style, fill: { type: 'image' as const, image: { version: 1 as const, assetId } } } }
}

describe('layer and linked media deletion', () => {
  it('removes approved image, video and audio within one forest and restores collection and timeline data on Undo', () => {
    const parent = newRectLayer(), photo = painted('photo')
    const video = newVideoLayer('film'), sound = newAudioLayer('music')
    const keep = newImageLayer('untouched')
    const scene = { ...emptyScene(), assets: [media('photo'), media('film', 'video'), media('music', 'audio'), media('untouched')],
      layers: [parent, ...[photo, video, sound].map(layer => ({ ...layer, parentId: parent.id })), keep],
      assetCollections: [{ id: 'clips', name: 'Clips', assetIds: ['photo', 'film', 'music', 'untouched'] }],
      timelines: [{ ...newTimeline(), layerIds: [parent.id, photo.id, video.id, sound.id, keep.id] }],
    }
    const roots = [photo.id, parent.id]
    const plan = planLayerMediaDeletion(initHistory(scene), roots)
    expect(plan.removable.map(asset => asset.id)).toEqual(['photo', 'film', 'music'])
    const command = makeDeleteLayersWithMediaCmd(scene, roots, plan.removable.map(asset => asset.id), 'Delete group and media')
    const next = command.execute(scene)
    expect(next.layers).toEqual([keep])
    expect(next.assets.map(asset => asset.id)).toEqual(['untouched'])
    expect(next.assetCollections?.[0].assetIds).toEqual(['untouched'])
    expect(next.timelines[0].layerIds).toEqual([keep.id])
    expect(command.undo(next)).toBe(scene)
    expect(command.execute(command.undo(next))).toEqual(next)
    expect(() => command.execute({ ...scene })).toThrow(/changed/)
  })

  it('retains a shared text texture, live instance, editable dependency, background and clipboard media', () => {
    const removed = ['text', 'instance', 'source', 'background', 'clipboard'].map(painted)
    const text = newTextLayer()
    const editable = newImageDocument(8, 8)
    const document = { ...editable, layers: editable.layers.map(layer => ({ ...layer,
      cels: { [editable.frames[0]]: { operations: [{ kind: 'image' as const, id: 'reference', assetId: 'source', width: 8, height: 8 }] } },
    })) }
    const base = emptyScene()
    const scene = { ...base, composition: { ...base.composition,
      backgroundFill: { type: 'image' as const, image: { version: 1 as const, assetId: 'background' } } },
      layers: [...removed, { ...text, text: { ...text.text!, textureAssetId: 'text' } },
        { ...newRectLayer(), instanceOf: removed[1].id, style: undefined }],
      assets: [...['text', 'instance', 'source', 'background', 'clipboard'].map(id => media(id)), { ...media('editable'), editableImage: document }],
    }
    const plan = planLayerMediaDeletion(initHistory(scene), removed.map(layer => layer.id), [newImageLayer('clipboard')])
    expect(plan.removable).toEqual([])
    expect(plan.retained.map(asset => asset.id)).toEqual(['text', 'instance', 'source', 'background', 'clipboard'])
  })

  it('protects media registered in another live scene', () => {
    const photo = media('photo')
    const source = { ...emptyScene(), assets: [photo] }
    const history = activateProject2DScene(initHistory(source), 'other', { name: 'Other scene' })
    const current = painted(photo.id)
    const plan = planLayerMediaDeletion({ ...history, present: { ...history.present, layers: [current] } }, [current.id])
    expect(plan).toEqual({ removable: [], retained: [photo] })
  })
})
