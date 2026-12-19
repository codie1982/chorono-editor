import { describe, expect, it } from 'vitest'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { modelBoxScene } from '@/lib/model3d/__tests__/modelBoxScene'
import { isModelBoxLocked, selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import { assertModelBoxView } from '@/lib/model3d/source/modelBoxView'
import { patchModelPresentation } from '@/lib/model3d/source/modelPatch'
import { removeModelSceneObjects } from '@/lib/model3d/source/modelSceneDeletion'
import { previewGeometryDrag } from '../hooks/drag/geometryDragPreview'
import { modelBoxPictureCommand } from './modelBoxPictureCommand'

const camera = { kind: 'scene-camera', cameraId: 'cameraB' } as const

describe('model box resolution lock', () => {
  it.each([[100, 100], [1920, 1080], [720, 1280]])('locks camera pixels at %dx%d and restores the free box after save and reopen', (width, height) => {
    const scene = modelBoxScene(2, width, height)
    const source = scene.layers[0]
    source.size = { width: 301.125, height: 200.625 }
    const original = structuredClone(source)
    const next = selectModelBoxPicture(source, camera, scene.assets)
    const command = modelBoxPictureCommand(scene, source, next)
    const changed = command.execute(scene)
    const locked = changed.layers[0]
    expect(locked.size).toEqual({ width, height })
    expect(locked.transform).toEqual(source.transform)
    expect(locked.model3d?.sceneObjects).toEqual(original.model3d?.sceneObjects)
    expect(command.undo(changed)).toEqual(scene)
    expect(command.execute(command.undo(changed))).toEqual(changed)
    expect(source).toEqual(original)
    const reopened = parseSceneJson(JSON.stringify(changed), true)
    const restored = reopened.layers[0]
    expect(isModelBoxLocked(restored)).toBe(true)
    const switched = selectModelBoxPicture(restored, { ...camera, cameraId: 'cameraA' }, scene.assets)
    expect(switched.size).toEqual({ width, height })
    expect(switched.model3d?.boxView?.freeSize).toEqual(original.size)
    const free = selectModelBoxPicture(switched, { kind: 'box-camera' }, scene.assets)
    expect(isModelBoxLocked(free)).toBe(false)
    expect(free.size).toEqual(original.size)
    expect(free.model3d?.sceneObjects).toEqual(original.model3d?.sceneObjects)
  })

  it('keeps imported legacy placements unchanged until a picture is explicitly selected', () => {
    const scene = modelBoxScene(2), source = scene.layers[0]
    source.model3d!.boxView = camera
    const copy = parseSceneJson(JSON.stringify(scene), true).layers[0]
    expect(copy.size).toEqual(source.size)
    expect(isModelBoxLocked(copy)).toBe(false)
    expect(selectModelBoxPicture(copy, camera, []).size).toEqual({ width: 100, height: 100 })
  })

  it('rejects a stale camera, invalid render size, bad saved dimensions and unknown media without a partial edit', () => {
    const source = modelBoxScene(2).layers[0]
    const original = structuredClone(source)
    expect(() => selectModelBoxPicture(source, { ...camera, cameraId: 'gone' }, [])).toThrow(/unavailable/)
    const invalid = { ...source, model3d: { ...source.model3d!, render: { ...source.model3d!.render!, width: 0 } } }
    expect(() => selectModelBoxPicture(invalid, camera, [])).toThrow()
    expect(() => assertModelBoxView({ ...camera, freeSize: { width: 10, height: 0 } })).toThrow(/dimensions/)
    const image = { kind: 'image', assetId: 'asset' } as const
    expect(() => selectModelBoxPicture(source, image, [])).toThrow(/unavailable/)
    for (const width of [NaN, 10.5, 0, 4097]) {
      expect(() => selectModelBoxPicture(source, image, [{ id: 'asset', type: 'image', url: '', name: 'still', width, height: 200 }])).toThrow(/media/)
    }
    expect(source).toEqual(original)
  })

  it('uses decoded media dimensions before metadata and preserves free size across three picture types', () => {
    const source = modelBoxScene(2).layers[0]
    const locked = selectModelBoxPicture(source, camera, [])
    const still = selectModelBoxPicture(locked, { kind: 'image', assetId: 'still' },
      [{ id: 'still', type: 'image', url: '', name: 'still', width: 10, height: 20 }], () => ({ width: 600, height: 300 }))
    expect(still.size).toEqual({ width: 600, height: 300 })
    const video = selectModelBoxPicture(still, { kind: 'video', assetId: 'clip' },
      [{ id: 'clip', type: 'video', url: '', name: 'clip', width: 320, height: 240 }])
    expect(video.size).toEqual({ width: 320, height: 240 })
    expect(selectModelBoxPicture(video, undefined, []).size).toEqual(source.size)
  })

  it('keeps animated or bound dimensions authoritative and refuses stale panel events', () => {
    const scene = modelBoxScene(2), source = scene.layers[0]
    const next = selectModelBoxPicture(source, camera, [])
    expect(() => modelBoxPictureCommand(scene, structuredClone(source), next)).toThrow(/editable/)
    source.paramBindings = { 'size.width': 'control' }
    expect(() => modelBoxPictureCommand(scene, source, next)).toThrow(/driven/)
  })

  it('blocks pointer resize, generic size patches and MCP box edits while preserving ordinary 2D motion', () => {
    const scene = modelBoxScene(2)
    const locked = scene.layers[0] = selectModelBoxPicture(scene.layers[0], camera, [])
    const preview = previewGeometryDrag({ base: scene, drag: { kind: 'resize', layerId: locked.id, originalLayer: locked,
      handle: 'se', startClientX: 0, startClientY: 0, displayTransform: locked.transform },
      event: { pointerId: 1, clientX: 41, clientY: 41, metaKey: false, ctrlKey: false, shiftKey: false },
      delta: { x: 41 / .41, y: 41 / .41 }, snap: { grid: false, pixel: false, size: 10 } })
    expect(preview.scene.layers[0]).toEqual(locked)
    expect(() => makeUpdateLayerCmd(locked.id, { size: { width: 800, height: 800 } }, locked).execute(scene)).toThrow(/locked/)
    expect(() => patchModelPresentation(locked, {}, { width: 1 })).toThrow(/locked/)
    const changed = makeUpdateLayerCmd(locked.id, { transform: { ...locked.transform, x: 200 } }, locked).execute(scene)
    expect(changed.layers[0].transform.x).toBe(200)
    expect(changed.layers[0].size).toEqual({ width: 100, height: 100 })
  })

  it('applies changes to the 3D output size and camera deletion in the same undo step as the model edit', () => {
    const scene = modelBoxScene(2), source = scene.layers[0]
    const locked = scene.layers[0] = selectModelBoxPicture(source, camera, [])
    const model3d = { ...locked.model3d!, render: { ...locked.model3d!.render!, width: 1920, height: 1080 } }
    const apply = makeUpdateLayerCmd(locked.id, { model3d }, locked, { contentOwnerId: locked.id })
    const changed = apply.execute(scene)
    expect(changed.layers[0].size).toEqual({ width: 1920, height: 1080 })
    expect(apply.undo(changed)).toEqual(scene)
    const removed = removeModelSceneObjects(model3d, { sceneObjectIds: ['cameraB'], primitiveIds: [], instanceIds: [] })
    const remove = makeUpdateLayerCmd(locked.id, { model3d: removed }, changed.layers[0], { contentOwnerId: locked.id })
    const result = remove.execute(changed)
    expect(result.layers[0].size).toEqual(source.size)
    expect(isModelBoxLocked(result.layers[0])).toBe(false)
    expect(remove.undo(result)).toEqual(changed)
  })
})
