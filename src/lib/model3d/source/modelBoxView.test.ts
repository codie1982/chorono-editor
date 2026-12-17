import { describe, expect, it } from 'vitest'
import { AssetIndex } from '../../asset/AssetIndex'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { videoFrameTime } from '../../asset/visual/videoFrameTime'
import { modelRendererPlugin } from '../render/modelRendererPlugin'
import { modelDefaults, newModelLayer, validateModel } from './modelDefaults'
import { modelBoxCamera, modelBoxCameraTarget, modelBoxVideoLayer, updateModelBoxCamera } from './modelBoxView'
import { dataWithCameras, modelBoxScene } from '../__tests__/modelBoxScene'
import { captureModelRenderGlb } from '../render/captureModelRenderGlb'

/** Camera and media choices must remain distinct from the outer 2D transform,
 * survive portable JSON, and retain clip-specific source asset ownership. */
describe('2D model box picture sources', () => {
  it.each([[100, 100], [1920, 1080], [720, 1280]])('round trips the independent %dx%d render size and chosen view', (width, height) => {
    const scene = modelBoxScene(2, width, height)
    const source = scene.layers[0].model3d!
    const previous = structuredClone(source)
    scene.layers[0].model3d = { ...source, boxView: { kind: 'scene-camera', cameraId: 'cameraB' } }
    const reopened = parseSceneJson(JSON.stringify(scene), true).layers[0]
    const data = reopened.model3d!
    validateModel(data)
    expect(modelBoxCameraTarget(data)?.id).toBe('cameraB')
    expect(modelBoxCamera(data).projection).toBe('orthographic')
    expect(data.sceneObjects?.activeCameraId).toBe('cameraA')
    expect(data.sceneObjects).toEqual(previous.sceneObjects)
    expect(data.render).toMatchObject({ width, height })
    expect(reopened.size).toEqual({ width: 460, height: 280 })
    expect(source).toEqual(previous)
  })

  it('allows a free view without a camera and rejects render before requesting a canvas', async () => {
    const scene = parseSceneJson(JSON.stringify(modelBoxScene(0)), true)
    const layer = scene.layers[0]
    expect(modelBoxCameraTarget(layer.model3d!)).toBeUndefined()
    expect(modelBoxCamera(layer.model3d!).projection).toBe('perspective')
    await expect(captureModelRenderGlb(scene, layer, 0, 100, 100, [])).rejects.toThrow(/enabled output camera/)
  })

  it('refuses a stale or disabled explicit render camera without falling back to the active one', async () => {
    const scene = modelBoxScene(2)
    const layer = scene.layers[0]
    layer.model3d!.sceneObjects!.objects[1].renderable = false
    for (const id of ['cameraB', 'missing']) {
      await expect(captureModelRenderGlb(scene, layer, 0, 100, 100, [], undefined, undefined, id)).rejects.toThrow(/enabled output camera/)
    }
    expect(modelBoxCameraTarget(layer.model3d!)?.id).toBe('cameraA')
  })

  it('uses an explicitly chosen camera and changes only its authored pose', () => {
    const source = { ...dataWithCameras(), boxView: { kind: 'scene-camera' as const, cameraId: 'cameraB' } }
    expect(modelBoxCamera(source).projection).toBe('orthographic')
    expect(modelBoxCamera(source).yaw).toBeCloseTo(-40)
    const next = updateModelBoxCamera(source, { ...modelBoxCamera(source), yaw: 20 })
    expect(modelBoxCamera(next).yaw).toBeCloseTo(20)
    expect(next.camera).toEqual(source.camera)
    expect(next.sceneObjects?.objects[0]).toEqual(source.sceneObjects?.objects[0])
    expect(source.sceneObjects?.objects[1]).toEqual(dataWithCameras().sceneObjects?.objects[1])
    expect(() => modelBoxCamera({ ...source, boxView: { kind: 'scene-camera', cameraId: 'removed' } })).toThrow(/unavailable/)
  })

  it('keeps the old automatic camera behavior and gives box camera independent control', () => {
    const source = dataWithCameras()
    expect(modelBoxCamera(source).yaw).toBeCloseTo(30)
    const box = { ...source, boxView: { kind: 'box-camera' as const } }
    const next = updateModelBoxCamera(box, { ...modelBoxCamera(box), yaw: 75 })
    expect(next.camera.yaw).toBe(75)
    expect(next.sceneObjects).toEqual(source.sceneObjects)
    expect(modelBoxCamera(source).yaw).toBeCloseTo(30)
  })

  it('persists rendered video choice and resolves it through the existing clip clock', () => {
    const layer = newModelLayer('box', 'mesh')
    layer.model3d = { ...layer.model3d!, boxView: { kind: 'video', assetId: 'render-mp4' } }
    validateModel(layer.model3d)
    const scene = { ...emptyScene(), layers: [layer] }
    const reopened = parseSceneJson(JSON.stringify(scene), true).layers[0]
    expect(reopened.model3d?.boxView).toEqual({ kind: 'video', assetId: 'render-mp4' })
    expect(modelBoxVideoLayer(reopened)?.video).toEqual({ assetId: 'render-mp4', muted: true })
    expect(videoFrameTime({ ...modelBoxVideoLayer(reopened)!, startMs: 1000 }, 1500, 4)).toBe(.5)
    expect(modelRendererPlugin.mediaDependencies?.(reopened)).toEqual({ assetIds: ['render-mp4'] })
    const index = new AssetIndex(); index.build([reopened])
    expect(index.getRefCount('mesh')).toBe(1)
    expect(index.getRefCount('render-mp4')).toBe(1)
    expect(() => updateModelBoxCamera(reopened.model3d!, modelBoxCamera(modelDefaults()))).toThrow(/no editable/)
  })

  it('rejects malformed picture descriptors before a source commit', () => {
    const data = modelDefaults('mesh')
    expect(() => validateModel({ ...data, boxView: { kind: 'image', assetId: '' } })).toThrow(/box view/)
    expect(() => validateModel({ ...data, boxView: { kind: 'scene-camera', cameraId: '../bad' } })).toThrow(/box view/)
  })
})
