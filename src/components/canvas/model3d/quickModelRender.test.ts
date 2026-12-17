import { afterEach, describe, expect, it, vi } from 'vitest'
import { modelBoxScene } from '@/lib/model3d/__tests__/modelBoxScene'
import * as capture from '@/lib/model3d/render/captureModelRenderGlb'
import { defaultModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import { selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import { assetSourcePool } from '@/lib/asset/sources'
import { quickRenderRequest, submitQuickRender, type QuickRenderHost, type QuickRenderOptions } from './quickModelRender'

afterEach(() => vi.restoreAllMocks())
const options: QuickRenderOptions = { frame: 12, quality: 'high', background: 'transparent' }

/** Queue operations are spies. The real frame resolver, camera selection and
 * asset ownership stay active up to the browser-only GLB capture boundary. */
function setup(locked = true) {
  const scene = modelBoxScene(2)
  if (locked) scene.layers[0] = selectModelBoxPicture(scene.layers[0], { kind: 'scene-camera', cameraId: 'cameraB' }, [])
  const document = new AbortController(), operation = new AbortController()
  const host: QuickRenderHost = { scope: ['project', 'box'], document: document.signal, getScene: () => scene,
    getRevision: () => 12, openEditor: vi.fn(), timeMs: 0 }
  const api = { begin: vi.fn(async () => 'job'), put: vi.fn(async () => {}), submit: vi.fn(async () => {}), cancel: vi.fn(async () => {}) }
  const bytes = new Uint8Array([1, 2])
  const glb = vi.spyOn(capture, 'captureModelRenderGlb').mockResolvedValue(bytes)
  return { host, document, operation, scene, api, glb, bytes, run: () => submitQuickRender(host, options, api, operation.signal) }
}

describe('camera-only Quick Render', () => {
  it('freezes camera B and the composition frame without switching the active 3D camera', async () => {
    const { scene, glb, bytes, api, run } = setup()
    const original = structuredClone(scene)
    await expect(run()).resolves.toBe('job')
    expect(glb.mock.calls[0][2]).toBe(200)
    expect(glb.mock.calls[0][8]).toBe('cameraB')
    expect(api.begin).toHaveBeenCalledWith('project', 'box', expect.objectContaining({
      cameraId: 'cameraB', cameraName: 'Side', startMs: 200, fps: 60, revision: 12, frameCount: 1,
      renderer: 'cpu-embree', settings: expect.objectContaining({ width: 100, height: 100, device: 'cpu', samples: 64 }),
    }))
    expect(api.put).toHaveBeenCalledWith('project', 'box', 'job', 0, bytes)
    expect(api.submit).toHaveBeenCalledWith('project', 'box', 'job')
    expect(scene).toEqual(original)
  })

  it('passes the HDRI and quality to WebGL2 and honors the source timebase', () => {
    const { scene } = setup()
    scene.composition.frameRate = 24
    const layer = scene.layers[0]
    expect(() => quickRenderRequest(scene, layer, 1, { ...options, background: 'hdri' })).toThrow(/HDRI/)
    layer.model3d!.renderEnvironment = { ...defaultModelEnvironment(), hdrHash: 'a'.repeat(64) }
    const gpu = quickRenderRequest(scene, layer, 1, { ...options, background: 'hdri' })
    expect(gpu).toMatchObject({ renderer: 'gpu-webgl2', startMs: 500, settings: { antiAliasing: 'high', device: 'gpu' }, environment: { visible: true } })
    expect(quickRenderRequest(scene, layer, 1, { ...options, background: 'opaque' }).environment?.visible).toBe(false)
    expect(layer.model3d!.renderEnvironment.visible).toBe(false)
  })

  it('refuses free view, stale camera, invalid resolution and out-of-range frame before preparing or enqueuing', async () => {
    const { scene, run, api, glb } = setup(false)
    await expect(run()).rejects.toThrow(/scene camera/)
    const layer = scene.layers[0] = selectModelBoxPicture(scene.layers[0], { kind: 'scene-camera', cameraId: 'cameraB' }, [])
    expect(() => quickRenderRequest(scene, layer, 1, { ...options, frame: 72 })).toThrow(/frame/)
    layer.size = { width: 90, height: 100 }
    await expect(run()).rejects.toThrow(/resolution/)
    layer.model3d!.sceneObjects!.objects[1].renderable = false
    await expect(run()).rejects.toThrow(/unavailable/)
    expect(api.begin).not.toHaveBeenCalled()
    expect(glb).not.toHaveBeenCalled()
  })

  it('cancels before capture without allocating a queue slot', async () => {
    const { operation, run, api, glb } = setup()
    operation.abort()
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' })
    expect(api.begin).not.toHaveBeenCalled()
    expect(glb).not.toHaveBeenCalled()
  })

  it.each(['begin', 'put', 'submit'] as const)('cancels a job racing %s in the same project and releases the source lease', async step => {
    const { document, api, run } = setup()
    const release = vi.fn()
    vi.spyOn(assetSourcePool, 'retainAssets').mockReturnValueOnce({ release })
    if (step === 'begin') api.begin.mockImplementationOnce(async () => { document.abort(); return 'job' })
    else api[step].mockImplementationOnce(async () => { document.abort() })
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' })
    expect(api.cancel).toHaveBeenCalledWith('project', 'box', 'job')
    expect(release).toHaveBeenCalledOnce()
    if (step !== 'submit') expect(api.submit).not.toHaveBeenCalled()
  })

  it('does not publish a GLB captured from an obsolete revision', async () => {
    const { host, glb, run, api } = setup()
    glb.mockImplementationOnce(async () => { host.getRevision = () => 13; return new Uint8Array([0]) })
    await expect(run()).rejects.toThrow(/source changed/)
    expect(api.begin).not.toHaveBeenCalled()
  })

  it('cancels a partially uploaded job and reports the upload error', async () => {
    const { api, run } = setup()
    api.put.mockRejectedValueOnce(new Error('No space'))
    await expect(run()).rejects.toThrow(/No space/)
    expect(api.cancel).toHaveBeenCalledOnce()
    expect(api.submit).not.toHaveBeenCalled()
  })
})
