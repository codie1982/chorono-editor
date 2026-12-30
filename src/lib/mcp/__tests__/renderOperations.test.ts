import { expect, it, vi } from 'vitest'
import { fakeEditor } from './support/fakeEditor'
import { defaultTransport } from '../../model3d/renderSettings/transport'
import { defaultToonFinish } from '../../model3d/renderSettings/toonFinish'
import { defaultModelRenderSettings } from '../../model3d/renderSettings/modelRenderSettings'
import { modelBoxScene } from '../../model3d/__tests__/modelBoxScene'
import { emptyComposition, placeRenderLayers } from '../../model3d/render/renderOutputEdit'
import type { RenderComposition } from '../../model3d/render/renderComposition'
import { editRenderOutput, readOutputEdits } from '../model3d/renderOutput'
import type { DesktopRenderJob } from '../../../components/desktop/desktopRender'

/** Run isolated QuickJS through the real catalog, plan store and broker. */
it('checks layers without reserving an output and rejects mixed and forged requests', async () => {
  const app = fakeEditor('Render check')
  const scene = modelBoxScene(2)
  scene.layers[0].model3d!.render!.device = 'cpu'
  app.replaceDocument(scene)
  const begin = vi.fn()
  const capacity = vi.fn(async () => ({ maxOutputBytes: 4 * 1024 ** 3, maxSourceBytes: 2 * 1024 ** 3, pressure: 'normal' }))
  app.host.render = { api: { capacity, begin, getComposition: vi.fn(), setComposition: vi.fn(), put: vi.fn(), submit: vi.fn(),
    list: vi.fn(), frame: vi.fn(), cancel: vi.fn() } }
  try {
    expect(await app.call('list_model3d_render_jobs',{})).toEqual({jobs:[]})
    expect(await app.call('run_script',{code:'scene.render.list()',dryRun:true})).toMatchObject({pendingRender:{name:'list_model3d_render_jobs'}})
    const input = { layerId: 'box', cameraId: 'cameraB', timeMs: 0, background: 'transparent',
      passes: ['beauty','alpha','mask'], target: { mode: 'only', instanceId: 'primary' } }
    const transport = {...defaultTransport,denoise:.8,temporal:true,adaptive:true,glossyMinSamples:1024}
    const quality = {...input,settings:{...defaultModelRenderSettings(),device:'cpu',transport},
      passes:['beauty','directG','indirectD','denoiseDelta','rawBeauty','sampleAO'],checkOnly:true}
    await expect(app.call('start_model3d_render',quality)).rejects.toThrow(/Transport v2/)
    const budget = {maxOutputBytes:4*1024**3,maxSourceBytes:2*1024**3,pressure:'normal',transport:{version:2,oidn:true,temporal:true,glossyMinSamples:4096}}
    const legacyTransport = {...budget,transport:{version:2,oidn:true}}
    capacity.mockResolvedValueOnce(legacyTransport)
    await expect(app.call('start_model3d_render',quality)).rejects.toThrow(/glossy sample minimum/)
    const withoutTemporal = {...budget,transport:{...budget.transport,temporal:false}}
    capacity.mockResolvedValueOnce(withoutTemporal)
    await expect(app.call('start_model3d_render',quality)).rejects.toThrow(/Temporal denoise/)
    const withoutFilter = {...budget,transport:{...budget.transport,oidn:false}}
    capacity.mockResolvedValueOnce(withoutFilter)
    await expect(app.call('start_model3d_render',quality)).rejects.toThrow(/OIDN/)
    capacity.mockResolvedValueOnce(budget)
    const report = {passes:quality.passes,shaderReport:{effective:{profile:'pbr-transport-v2',transport}}}
    expect(await app.call('start_model3d_render',quality)).toMatchObject(report)
    capacity.mockResolvedValueOnce(budget)
    const probe = await app.call('run_script',{code:'scene.render.capabilities('+JSON.stringify(quality)+')',dryRun:true})
    expect(await app.call('apply_script_plan',{planId:probe.planId,expectedRevision:probe.revision,readToken:probe.readToken})).toMatchObject(report)
    const gpu = {...input,settings:{...defaultModelRenderSettings(),device:'gpu',shader:'toon',toonProfile:'material'}}
    expect(await app.call('start_model3d_render',{...gpu,checkOnly:true})).toMatchObject({supportedPasses:input.passes})
    await expect(app.call('start_model3d_render',{...gpu,settings:{...gpu.settings,shader:'pbr'},checkOnly:true})).rejects.toThrow(/CPU/)
    const data = { ...input, target: { mode: 'visible', instanceId: 'primary' },
      passes: ['beauty','objectId','materialId','visibleMask','depth','normal'] }
    const checked = await app.call('start_model3d_render', { ...data, checkOnly: true })
    expect(checked).toMatchObject({ passes: data.passes, addedFrameFiles: 6 })
    expect(checked.capacity).toMatchObject({pressure:'normal',maxOutputBytes:4 * 1024 ** 3})
    capacity.mockResolvedValueOnce({maxOutputBytes:0,maxSourceBytes:0,pressure:'critical'})
    await expect(app.call('start_model3d_render', { ...data, checkOnly: true })).rejects.toThrow(/storage/)
    expect(checked.estimatedUncompressedBytes).toBe(48 * checked.settings.width * checked.settings.height)
    await expect(app.call('start_model3d_render', { ...data, target: input.target, checkOnly: true })).rejects.toThrow(/visible/)
    await expect(app.call('start_model3d_render', { ...data, settings: gpu.settings, checkOnly: true })).rejects.toThrow(/CPU/)
    const ink={...input,checkOnly:true,passes:['beauty','clean','outline'],settings:{...gpu.settings,device:'cpu'}}
    expect(await app.call('start_model3d_render',ink)).toMatchObject({passes:ink.passes,addedFrameFiles:2})
    await expect(app.call('start_model3d_render',{...ink,settings:gpu.settings})).rejects.toThrow(/CPU/)
    expect((await app.call('start_model3d_render',ink)).supportedPasses).not.toContain('indirectDiffuse')
    const history={version:1,method:'ink-coverage',weight:.6,relativeDepth:.01,normalDegrees:20}
    const gi={version:1,enabled:true,bounces:3,intensity:.7,seed:9,colorBleed:.5,toonCap:.11}
    const planes=['beauty','faceShadow','directBeautyLinear','diffuseGiRaw','diffuseGiApplied','giEligibleCoverage','giDepthMean']
    const diffuse={...ink,passes:planes,settings:{...ink.settings,samples:8,history,gi}}
    const expected={passes:planes,shaderReport:{effective:{profile:'toon-diffuse-gi-v1',gi}}}
    expect(await app.call('start_model3d_render',diffuse)).toMatchObject(expected)
    const planGI=await app.call('run_script',{code:'scene.render.capabilities('+JSON.stringify(diffuse)+')',dryRun:true})
    expect(await app.call('apply_script_plan',{planId:planGI.planId,expectedRevision:planGI.revision,readToken:planGI.readToken})).toMatchObject(expected)
    const physical={...diffuse,settings:{...ink.settings,shader:'pbr',gi},passes:planes.filter(p=>p!=='faceShadow')}
    expect(await app.call('start_model3d_render',physical)).toMatchObject({
      shaderReport:{requested:{gi},effective:{profile:'pbr-diffuse-gi-v1',gi:{...gi,toonCap:.15}}}})
    await expect(app.call('start_model3d_render',{...physical,passes:planes})).rejects.toThrow()
    await expect(app.call('start_model3d_render',{...diffuse,settings:ink.settings})).rejects.toThrow()
    await expect(app.call('start_model3d_render',{...diffuse,settings:{...ink.settings,gi:{...gi,seed:-1}}})).rejects.toThrow()
    const reference={samples:8,seed:42,maxDistance:10,saturation:1,shadowMix:.5}
    const toonGI={enabled:true,quality:'reference',strength:0,reference}
    const bounce={...ink,passes:['beauty','indirectDiffuse'],settings:{...ink.settings,samples:8,history,toonGI}}
    expect(await app.call('start_model3d_render',bounce)).toMatchObject({passes:bounce.passes,settings:{history,toonGI},shaderReport:{effective:{history,toonGI}}})
    const script=await app.call('run_script',{code:'scene.render.capabilities('+JSON.stringify(bounce)+')',dryRun:true})
    expect(script.pendingRender.input).toMatchObject(bounce)
    expect(await app.call('apply_script_plan',{planId:script.planId,expectedRevision:script.revision,readToken:script.readToken}))
      .toMatchObject({passes:bounce.passes,settings:{history,toonGI},shaderReport:{effective:{history,toonGI}}})
    await expect(app.call('start_model3d_render',{...bounce,settings:ink.settings})).rejects.toThrow(/GI/)
    await expect(app.call('start_model3d_render',{...bounce,settings:{...bounce.settings,device:'gpu'}})).rejects.toThrow()
    const light = { ...input, checkOnly: true, passes: ['beauty','ao','specular','reflection'],
      settings: { ...defaultModelRenderSettings(), device: 'cpu', shader: 'pbr' }, ao: { radius: 4, samples: 32 } }
    expect(await app.call('start_model3d_render', light)).toMatchObject({ ao: light.ao, passes: light.passes })
    await expect(app.call('start_model3d_render', { ...light, ao: { radius: 1, samples: 0 } })).rejects.toThrow()
    await expect(app.call('start_model3d_render', { ...light, settings: { ...light.settings, shader: 'toon' } })).rejects.toThrow(/PBR/)
    const code = 'scene.render.capabilities(' + JSON.stringify(input) + ')'
    const plan = await app.call('run_script', { code, dryRun: true })
    expect(plan.pendingRender.input).toMatchObject({ checkOnly: true, ...input })
    const { planId, revision: expectedRevision, readToken } = plan
    const result = await app.call('apply_script_plan', { planId, expectedRevision, readToken })
    expect(result).toMatchObject({ checkOnly: true, cameraId: 'cameraB', supportedPasses: [...input.passes,'objectId','materialId','depth','normal','ao','dof','specular','reflection'], addedFrameFiles: 0 })
    expect(await app.call('start_model3d_render', { ...input, checkOnly: true })).toMatchObject({ passes: result.passes })
    await expect(app.call('run_script', { code: code + ';' + code })).rejects.toThrow(/one host operation/)
    await expect(app.call('run_script', { code: code + ';scene.addRect({})' })).rejects.toThrow()
    await expect(app.call('run_script', { code: 'scene.render.start({layerId:"box",passes:["unknown"]})', dryRun: true })).rejects.toThrow(/Invalid arguments/)
    await expect(app.call('run_script', { code: 'scene.render.cancel({sessionId:"other"})' })).rejects.toThrow(/authorization/)
    const edit = { operation: 'use_render', jobId: '00112233-4455-6677-8899-aabbccddeeff' }
    await expect(app.rawCall('apply_model3d_render', edit)).rejects.toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' })
    await expect(app.call('apply_model3d_render', edit)).rejects.toThrow(/authorized Desktop/)
    expect(begin).not.toHaveBeenCalled()
    expect(app.historyLength()).toBe(0)
  } finally { await app.close() }
})

it('updates only owned clips and rejects stale, incomplete and foreign edits without a write', async () => {
  const job: DesktopRenderJob = { id: 'owned', state: 'completed', frameCount: 1, fps: 30, startMs: 0, revision: 1,
    createdAt: '2026-12-17T00:00:00Z', completed: 1, raw: true, imageBytes: 1900, warnings: [], environment: null,
    settings: { ...defaultModelRenderSettings(), device: 'cpu', renderer: 'cpu-embree',shader:'toon' }, passVersion:2,passes: ['beauty','alpha','clean','outline'] }
  const insert = (passes: NonNullable<DesktopRenderJob['passes']>) =>
    placeRenderLayers(emptyComposition, new Map([[job.id, job]]), job.id, [...passes]).composition
  const visible = (value: RenderComposition) => value.layers.filter(layer => layer.visible)
    .flatMap(layer => layer.clips.map(clip => clip.pass))
  expect(visible(insert(['beauty','outline','clean']))).toEqual(['beauty'])
  expect(visible(insert(['outline']))).toEqual(['outline'])
  expect(visible(insert(['clean','outline']))).toEqual(['clean'])
  let saved: RenderComposition | null = null
  const setComposition = vi.fn(async (_project, _scene, value, previous) => {
    expect(previous).toEqual(saved)
    saved = value
  })
  const output: Parameters<typeof editRenderOutput>[0] = { job, scope: [undefined, 'box'], api: {
    getComposition: async () => saved, setComposition, list: async () => [job],
    begin: vi.fn(), put: vi.fn(), submit: vi.fn(), cancel: vi.fn(), frame: vi.fn(),
  } }
  const edit = (args: Record<string, unknown>) => editRenderOutput(output, args, () => {})
  const add = { operation: 'add_layers', passes: ['beauty','alpha'], expectedOutputRevision: readOutputEdits(saved, job).outputRevision }
  const result = await edit(add)
  expect(result.clips.map(clip => clip.visible)).toEqual([false, true])
  expect(setComposition).toHaveBeenCalledTimes(1)
  await expect(edit(add)).rejects.toThrow(/outputRevision/)
  const patch = { operation: 'edit_clip', expectedOutputRevision: result.outputRevision, clipId: result.clips[0].id }
  await expect(edit({ ...patch, clipId: 'foreign' })).rejects.toThrow(/belonging/)
  await expect(edit({ ...patch, opacity: 1.1 })).rejects.toThrow(/opacity/)
  const changed = await edit({ ...patch, visible: true, opacity: 0.7, blend: 'multiply' })
  expect(changed.clips[0]).toMatchObject({ opacity: 0.7, visible: true, blend: 'multiply' })
  expect(setComposition).toHaveBeenCalledTimes(2)
  const batch={operation:'batch',expectedOutputRevision:changed.outputRevision,
    edits:[{operation:'edit_clip',clipId:patch.clipId,opacity:.2},{operation:'edit_clip',clipId:'foreign',visible:false}]}
  await expect(edit(batch)).rejects.toThrow(/belonging/)
  expect(setComposition).toHaveBeenCalledTimes(2)
  await expect(edit({...patch,expectedOutputRevision:changed.outputRevision,ink:{opacity:1}})).rejects.toThrow(/Beauty/)
  const grouped=await edit({...batch,edits:[batch.edits[0],{operation:'edit_clip',clipId:patch.clipId,visible:false}]})
  expect(grouped.clips[0]).toMatchObject({opacity:.2,visible:false})
  expect(setComposition).toHaveBeenCalledTimes(3)
  const removed = await edit({ ...patch, operation: 'remove_clip', expectedOutputRevision: grouped.outputRevision })
  expect(removed.clips).toHaveLength(1)
  const ink={opacity:.4,color:'#1234aa'}
  const target={...patch,clipId:removed.clips[0].id,expectedOutputRevision:removed.outputRevision}
  const painted=await edit({...target,ink})
  expect(painted.clips[0].ink).toEqual(ink)
  const reset=await edit({...target,expectedOutputRevision:painted.outputRevision,clearInk:true})
  expect(reset.clips[0].ink).toBeUndefined()
})

it('rejects incompatible operation fields and excessive CPU requests during preflight', async () => {
  const app = fakeEditor('Render limits')
  const scene = modelBoxScene(2, 2048, 2048)
  scene.layers[0].model3d!.render!.device = 'cpu'
  scene.composition.durationMs = 5000
  app.replaceDocument(scene)
  const begin = vi.fn()
  app.host.render = { api: { begin, getComposition: vi.fn(), setComposition: vi.fn(), put: vi.fn(), submit: vi.fn(),
    list: vi.fn(), frame: vi.fn(), cancel: vi.fn() } }
  try {
    const args = { layerId: 'box', checkOnly: true, frameCount: 60, fps: 24 }
    await expect(app.call('start_model3d_render', args)).rejects.toThrow(/4 GiB/)
    const compact = { ...args, settings: { ...defaultModelRenderSettings(), device: 'cpu', shader: 'toon',
      samples: 4, width: 2048, height: 2048, toonFinish: { ...defaultToonFinish, compactBeauty: true } } }
    const budget = { estimatedUncompressedBytes: 60 * 2048 * 2048 * 4 }
    expect(await app.call('start_model3d_render', compact)).toMatchObject(budget)
    const preview = await app.call('run_script', { code: 'scene.render.capabilities(' + JSON.stringify(compact) + ')', dryRun: true })
    expect(await app.call('apply_script_plan', { planId: preview.planId, expectedRevision: preview.revision, readToken: preview.readToken })).toMatchObject(budget)
    await expect(app.call('start_model3d_render', { ...compact, passes: ['beauty', 'depth'] })).rejects.toThrow(/4 GiB/)
    const jobId = '00112233-4455-6677-8899-aabbccddeeff'
    await expect(app.call('apply_model3d_render', { jobId, operation: 'use_render', opacity: 0.5 })).rejects.toThrow(/Incompatible/)
    await expect(app.call('apply_model3d_render',{jobId,operation:'use_sequence',index:1})).rejects.toThrow(/Incompatible/)
    await expect(app.call('apply_model3d_render',{jobId,operation:'use_sequence',maskJobId:jobId})).rejects.toThrow(/maskPass/)
    await expect(app.call('apply_model3d_render',{jobId,operation:'use_sequence',maskPass:'alpha'})).rejects.toThrow(/authorized/)
    const plan=await app.call('run_script',{code:'scene.render.edit('+JSON.stringify({jobId,operation:'use_sequence',maskPass:'mask'})+')',dryRun:true})
    expect(plan.pendingRender.input).toMatchObject({jobId,operation:'use_sequence',maskPass:'mask'})
    await expect(app.call('apply_model3d_render', { jobId, operation: 'add_layers', passes: ['beauty'] })).rejects.toThrow(/outputRevision/)
    await expect(app.call('apply_model3d_render', { jobId, operation: 'edit_clip', expectedOutputRevision: 'rev',
      clipId: 'target', maskClipId: 'mask' })).rejects.toThrow(/maskJobId/)
    expect(begin).not.toHaveBeenCalled()
    expect(app.historyLength()).toBe(0)
  } finally { await app.close() }
})
