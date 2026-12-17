import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopRenderJob } from '@/components/desktop/desktopRender'
import { editorMediaProbes } from '@/lib/asset/metadata/editorMediaProbes'
import { assetSourcePool } from '@/lib/asset/sources'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { acquirePortableScene } from '@/lib/export/portable/PortableSceneOutput'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { modelBoxScene } from '@/lib/model3d/__tests__/modelBoxScene'
import { modelBoxOutput, modelBoxSourceHash } from '@/lib/model3d/render/modelBoxOutput'
import { selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import { applyModelBoxOutput } from './modelBoxOutputCommand'
import { quickRenderRequest, type QuickRenderHost } from './quickModelRender'

const leases: { release(): void }[] = []
afterEach(() => {
  for (const lease of leases.splice(0)) lease.release()
  vi.restoreAllMocks()
})

/** Exercise the real editor command and asset transfer. Only native PNG
 * transfer and DOM metadata decoding are mocked in this headless test. */
function setup() {
  let scene = modelBoxScene(2), revision = 1
  const document = new AbortController(), operation = new AbortController()
  const box = scene.layers[0] = selectModelBoxPicture(scene.layers[0], { kind: 'scene-camera', cameraId: 'cameraB' }, [])
  const apply = vi.fn((command: EditorCommand) => {
    scene = command.execute(scene)
    revision++
    leases.push(assetSourcePool.retainAssets(scene.assets, { transferCreators: true }))
  })
  const host: QuickRenderHost = { document: document.signal, scope: ['project', 'box'], apply,
    getScene: () => scene, getRevision: () => revision, timeMs: 0, openEditor: vi.fn() }
  const { settings, renderer, ...request } = quickRenderRequest(scene, box, revision,
    { frame: 12, quality: 'draft', background: 'transparent' })
  const job: DesktopRenderJob = { ...request, settings: { ...settings, renderer }, id: 'job', state: 'completed',
    completed: 1, raw: true, imageBytes: 1, warnings: [], createdAt: '2026-12-15T00:00:00Z' }
  const api = { frame: vi.fn(async () => new Uint8Array([137, 80, 78, 71])) }
  const decode = vi.spyOn(editorMediaProbes, 'image').mockResolvedValue({ width: 100, height: 100, durationMs: 0 })
  const run = (automatic = true) => applyModelBoxOutput(host, host.getScene().layers[0], job, 0, automatic, api, operation.signal)
  return { run, host, job, box, apply, document, operation, api, decode }
}

describe('3D Preview outputs', () => {
  it('adopts a portable camera still in the same layer and retains the editable source after save/reopen', async () => {
    const { run, host, box, apply, api, job } = setup()
    const before = host.getScene()
    await run()
    expect(api.frame).toHaveBeenCalledWith('project', 'box', 'job', 0)
    const after = host.getScene(), rendered = after.layers[0]
    expect(after.layers).toHaveLength(1)
    expect(rendered).toMatchObject({ id: 'box', size: { width: 100, height: 100 },
      model3d: { assetId: 'mesh', boxView: { kind: 'image', assetId: after.assets[1].id, freeSize: box.model3d?.boxView?.freeSize } } })
    expect(rendered.model3d?.sceneObjects).toEqual(box.model3d?.sceneObjects)
    expect(after.assets[1].metadata?.modelRender).toMatchObject({ cameraId: 'cameraB', frame: 12, sourceHash: job.modelSourceHash })
    const [command] = apply.mock.calls[0]
    const reverted = command.undo(after)
    expect(reverted.assets).toEqual(before.assets)
    expect(reverted.layers[0]).toEqual(before.layers[0])
    expect(command.execute(reverted).layers[0]).toEqual(rendered)
    const portable = await acquirePortableScene(after)
    try {
      const reopened = parseSceneJson(JSON.stringify(portable.value), true)
      expect(reopened.assets[1].url).toMatch(/^data:image\/png/)
      expect(reopened.assets[1].metadata?.modelRender).toEqual(after.assets[1].metadata?.modelRender)
      const saved = reopened.layers[0]
      expect(modelBoxSourceHash(reopened, saved)).toBe(job.modelSourceHash)
      const camera = selectModelBoxPicture(saved, { kind: 'scene-camera', cameraId: 'cameraB' }, reopened.assets)
      expect(camera.size).toEqual({ width: 100, height: 100 })
      expect(selectModelBoxPicture(camera, { kind: 'box-camera' }, reopened.assets).size).toEqual({ width: 460, height: 280 })
    } finally { portable.release() }
    await run(false)
    expect(host.getScene().assets).toHaveLength(2)
    expect(api.frame).toHaveBeenCalledOnce()
  })

  it('marks 3D edits stale, excludes 2D placement, and allows explicit use of an older image', async () => {
    const { run, host, box, job, apply } = setup()
    box.transform.x += 17
    expect(modelBoxSourceHash(host.getScene(), box)).toBe(job.modelSourceHash)
    box.model3d!.camera.yaw += 8
    expect(modelBoxSourceHash(host.getScene(), box)).not.toBe(job.modelSourceHash)
    await expect(run()).rejects.toThrow(/source changed/)
    expect(apply).not.toHaveBeenCalled()
    await run(false)
    expect(host.getScene().assets[1].metadata?.modelRender?.sourceHash).toBe(job.modelSourceHash)
  })

  it.each(['layer deleted', 'camera switched', 'project replaced', 'panel closed', 'new revision'])('discards a late frame after %s', async change => {
    const { run, host, api, box, apply, operation, document, decode } = setup()
    api.frame.mockImplementationOnce(async () => {
      const scene = host.getScene()
      if (change === 'layer deleted') scene.layers = []
      if (change === 'camera switched') scene.layers[0] = selectModelBoxPicture(box, { kind: 'scene-camera', cameraId: 'cameraA' }, [])
      if (change === 'project replaced') document.abort()
      if (change === 'panel closed') operation.abort()
      if (change === 'new revision') host.getRevision = () => 2
      return new Uint8Array([1])
    })
    await expect(run()).rejects.toThrow()
    expect(apply).not.toHaveBeenCalled()
    expect(decode).not.toHaveBeenCalled()
  })

  it('preserves the last valid image on decode, dimension or source failures', async () => {
    const { run, host, job, decode, api, apply } = setup()
    await run()
    const before = host.getScene()
    job.id = 'next'
    decode.mockResolvedValueOnce({ width: 90, height: 100, durationMs: 0 })
    await expect(run(false)).rejects.toThrow(/dimensions/)
    decode.mockRejectedValueOnce(new Error('Bad PNG'))
    await expect(run(false)).rejects.toThrow(/Bad PNG/)
    api.frame.mockRejectedValueOnce(new Error('Removed'))
    await expect(run(false)).rejects.toThrow(/Removed/)
    expect(host.getScene()).toBe(before)
    expect(apply).toHaveBeenCalledOnce()
  })

  it('reconnects a lost image from the native frame using the same asset ID, with undo', async () => {
    const { run, host, job, api, apply, operation } = setup()
    await run()
    const before = host.getScene(), previous = before.assets[1]
    await applyModelBoxOutput(host, before.layers[0], job, 0, false, api, operation.signal, previous.id)
    const after = host.getScene()
    expect(after.assets).toHaveLength(2)
    expect(after.assets[1].id).toBe(previous.id)
    expect(after.assets[1].url).not.toBe(previous.url)
    expect(after.layers[0].model3d?.boxView).toEqual(before.layers[0].model3d?.boxView)
    expect(api.frame).toHaveBeenCalledTimes(2)
    expect(apply.mock.calls[1][0].undo(after)).toEqual(before)
  })

  it('rejects unfinished and nonexistent frames before touching the output', async () => {
    const { run, job, api } = setup()
    job.state = 'cancelled'
    await expect(run(false)).rejects.toThrow(/not ready/)
    expect(() => modelBoxOutput('box', job, 1)).toThrow()
    expect(() => modelBoxOutput('box', job, -1)).toThrow()
    expect(api.frame).not.toHaveBeenCalled()
  })
})

describe('3D Preview render sequences',()=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ8kAAAAASUVORK5CYII=','base64')
  function shots(){
    const state=setup()
    const job:DesktopRenderJob={...state.job,settings:{...state.job.settings,width:1,height:1},
      frameCount:3,completed:3,range:'animation',passes:['beauty','alpha']}
    const matte:DesktopRenderJob={...job,id:'matte',target:{mode:'only',instanceId:'primary',nodeId:'n0',name:'Matte'},passes:['beauty','mask']}
    const queue={list:async()=>[job,matte],frame:vi.fn(async(_project:string|undefined,_layer:string,id:string,index:number)=>{
      if (!['job','matte'].includes(id)||index>=3) throw Error('Wrong frame')
      return new Uint8Array(png)
    })}
    return {...state,job,matte,queue}
  }
  it('adopts separate channels in a single Undo and reopens both without queue access',async()=>{
    const {applyModelBoxSequence,savedSequenceView}=await import('./modelBoxSequenceCommand')
    const {sequencePng}=await import('@/lib/model3d/render/boxSequence/reader')
    const {host,box,apply,job,matte,queue,operation}=shots()
    const before=host.getScene()
    const result=await applyModelBoxSequence(host,box,job,{job:matte,pass:'mask'},queue,operation.signal)
    expect(queue.frame).toHaveBeenCalledTimes(6)
    expect(apply).toHaveBeenCalledTimes(1)
    const after=host.getScene(), command=apply.mock.calls[0][0]
    expect(after.layers[0].model3d!.boxView).toMatchObject({kind:'sequence',assetId:result.assetId,
      mask:{assetId:result.maskAssetId,pass:'mask'}})
    expect(command.undo(after)).toEqual(before)
    expect(command.execute(before)).toEqual(after)
    const portable=await acquirePortableScene(after)
    try {
      const restored=parseSceneJson(JSON.stringify(portable.value))
      const assets=restored.assets.filter(a=>a.type==='modelRenderSequence')
      expect(assets).toHaveLength(2)
      const again=savedSequenceView(assets[0],box,assets,job.modelSourceHash!,{assetId:assets[1].id,pass:'mask'})
      expect(again.model3d!.boxView).toEqual(after.layers[0].model3d!.boxView)
      for (const asset of assets) expect(Buffer.from(await (await sequencePng(asset,2,operation.signal)).arrayBuffer())).toEqual(png)
    } finally {portable.release()}
  })

  it('rejects a missing mask frame, changed scene and cancelled binding without partial adoption',async()=>{
    const {applyModelBoxSequence}=await import('./modelBoxSequenceCommand')
    const {host,box,apply,job,matte,queue,operation}=shots()
    const bind=()=>applyModelBoxSequence(host,box,job,{job:matte,pass:'mask'},queue,operation.signal)
    const initial=host.getScene()
    queue.frame.mockImplementation(async (_p,_l,id,index)=>{
      if(id==='matte' && index===1) throw Error('Missing mask')
      return new Uint8Array(png)
    })
    await expect(bind()).rejects.toThrow(/frame 2.*Missing mask/)
    queue.frame.mockImplementationOnce(async()=>{operation.abort();return new Uint8Array(png)})
    await expect(bind()).rejects.toThrow(/abort/i)
    await expect(applyModelBoxSequence(host,box,{...job,modelSourceHash:'stale'},undefined,queue,new AbortController().signal)).rejects.toThrow(/changed/)
    expect(apply).not.toHaveBeenCalled()
    expect(host.getScene()).toBe(initial)
  })
})
