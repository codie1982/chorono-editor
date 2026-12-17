import { expect, it, vi } from 'vitest'
import { quickRenderRequest } from '../../../components/canvas/model3d/quickModelRender'
import { modelBoxScene } from '../../model3d/__tests__/modelBoxScene'
import { selectModelBoxPicture } from '../../model3d/source/modelBoxSizing'
import { defaultModelEnvironment } from '../../model3d/renderSettings/modelEnvironment'
import { desktopStill, submitDesktopRender, lookupDesktopRender } from './desktopRender'
import type { MCPHost } from '../editor'
import { DesktopRenderHandles } from './DesktopRenderHandles'

/** Reuse the real 3D preview request as the lighting and framing reference. */
function setup() {
  const scene = modelBoxScene(2)
  scene.composition.frameRate = 24
  const layer = scene.layers[0] = selectModelBoxPicture(scene.layers[0], { kind: 'scene-camera', cameraId: 'cameraA' }, [])
  const api = { begin: vi.fn(async () => 'native'), put: vi.fn(async () => {}), submit: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}), list: vi.fn(async () => []), frame: vi.fn(), getComposition: vi.fn(), setComposition: vi.fn() }
  const render = { api, projectKey: 'project' }
  const lifetime = new AbortController()
  const host = { render, editor: { getScene: () => scene, getRevision: () => 8, isTransactionActive: () => false,
    getDocumentSignal: () => lifetime.signal } } as unknown as MCPHost
  const quick = () => quickRenderRequest(scene, layer, 8, { frame: 12, background: 'transparent', quality: 'draft' })
  const request = () => desktopStill(scene, layer.id, quick().settings, 8, 500)
  const run = () => submitDesktopRender(host, render, scene, layer.id, request(), undefined, async () => new Uint8Array([1]))
  return { scene, layer, api, lifetime, host, quick, request, run }
}

it('preserves the panel sky and HDR lighting even with invisible camera background', async () => {
  const { layer, quick, request, run, api } = setup()
  expect(request()).toEqual(quick())
  layer.model3d!.renderEnvironment = { ...defaultModelEnvironment(), hdrHash: 'a'.repeat(64), skyStrength: 2, visible: true }
  expect(request()).toEqual(quick())
  await expect(run()).resolves.toMatchObject({ cameraId: 'cameraA', timeMs: 500, fps: 24, background: 'transparent' })
  expect(api.begin).toHaveBeenCalledWith('project', 'box', quick())
  expect(api.submit).toHaveBeenCalledWith('project', 'box', 'native')
  expect(layer.model3d!.renderEnvironment.visible).toBe(true)
})

it('cancels the reservation on a document change during handoff', async () => {
  const { api, lifetime, run } = setup()
  api.put.mockImplementation(async () => lifetime.abort())
  await expect(run()).rejects.toThrow()
  expect(api.cancel).toHaveBeenCalledWith('project', 'box', 'native')
  expect(api.submit).not.toHaveBeenCalled()
})

it('does not authorize a native queue id, another connection, session or folder', async () => {
  const { host, run } = setup()
  const handles = new DesktopRenderHandles()
  const result = await run()
  const id = handles.register('client', 'session', result).jobId
  expect(handles.find('native', 'client', 'session')).toBeUndefined()
  expect(() => handles.find(id, 'other', 'session')).toThrow('not found')
  expect(() => handles.find(id, 'client', 'other')).toThrow('not found')
  host.render!.projectKey = 'elsewhere'
  await expect(lookupDesktopRender(host, result.desktop)).rejects.toThrow('different document')
})

import { withRenderOptions } from './renderOptions'
import { preparationStatus } from './renderUpload'
import { validateToolCall } from '../catalog'
import { modelRenderShotSample } from '../../model3d/render/modelRenderSequence'

it('routes camera B and an isolated instance without modifying A, refusing unrepresentable backgrounds and scopes', async () => {
  const { layer, request } = setup()
  const model = layer.model3d!
  const options = { cameraId: 'cameraB', background: 'transparent', target: { mode: 'only', instanceId: 'primary' } } as const
  await validateToolCall('start_model3d_render', {layerId:layer.id, ...options})
  expect(withRenderOptions(request(), model, options, 8000)).toMatchObject({ cameraId: 'cameraB', cameraName: 'Side', target: options.target })
  expect(model.sceneObjects!.activeCameraId).toBe('cameraA')
  expect(() => withRenderOptions(request(),model,{cameraId:'bad'},8000)).toThrow('camera')
  expect(() => withRenderOptions(request(),model,{background:'hdri'},8000)).toThrow('GPU')
  expect(() => withRenderOptions(request(),model,{target:{ mode:'exclude',primitiveId:'bad'}},8000)).toThrow('primitive')
  expect(() => withRenderOptions(request(),model,{target:{ mode:'only',instanceId:'bad'}},8000)).toThrow('instance')
  expect(() => withRenderOptions(request(),model,{target:{ mode:'only',instanceId:'primary',primitiveId:'bad'}},8000)).toThrow('exactly one')
  expect(() => withRenderOptions(request(),model,{ frameCount:181 },8000)).toThrow('duration')
})

it('samples 192 poses with shared cuts exactly once and hands off one queue job', async () => {
  const { scene, layer, api, host, request } = setup()
  const shots = [{cameraId:'cameraA', firstFrame:0, lastFrame:44}, {cameraId:'cameraB',firstFrame:44,lastFrame:160},
    {cameraId:'cameraA',firstFrame:160,lastFrame:191}]
  const job = withRenderOptions(request(),layer.model3d!,{shots,fps:24},8000)
  expect(job.frameCount).toBe(192)
  const times: number[] = [], cameras: (string|undefined)[] = []
  await submitDesktopRender(host,host.render!,scene,layer.id,job,undefined,async (_,__,time,___,____,camera) => {
    times.push(time); cameras.push(camera); return new Uint8Array(1)
  })
  await vi.waitFor(()=>expect(api.submit).toHaveBeenCalledTimes(1))
  expect(times).toEqual(Array.from({length:192},(_,i)=>i*1000/24))
  expect([43,44,159,160].map(i=>cameras[i])).toEqual(['cameraA','cameraB','cameraB','cameraA'])
  expect(modelRenderShotSample(job.shots,191)?.sourceFrame).toBe(191)
  expect(api.put).toHaveBeenCalledTimes(192)
  expect(() => withRenderOptions(request(),layer.model3d!,{shots,frameCount:1},8000)).toThrow('shots')
})

it('can cancel while poses are still being staged', async () => {
  const { scene, layer, api, host, request, lifetime } = setup()
  const job = withRenderOptions(request(),layer.model3d!,{frameCount:3},8000)
  await submitDesktopRender(host,host.render!,scene,layer.id,job,undefined,async (_,__,time,___,signal) => {
    if(time>500) await new Promise<void>(resolve=>signal!.addEventListener('abort',()=>resolve(),{once:true}))
    return new Uint8Array(1)
  })
  expect(preparationStatus(lifetime.signal, 'native',true)).toMatchObject({state:'cancelled',prepared:1})
  await vi.waitFor(()=>expect(api.cancel).toHaveBeenCalledTimes(1))
  expect(api.submit).not.toHaveBeenCalled()
})
