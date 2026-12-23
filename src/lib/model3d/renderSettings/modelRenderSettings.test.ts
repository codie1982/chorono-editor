import { describe, expect, it } from 'vitest'
import { activeToonGI, assertModelRenderSettings, balancedPbrLighting, defaultModelRenderSettings, liveGpuPbrSettings, modelRenderCliArgs } from './modelRenderSettings'
import { defaultTransport } from './transport'
import { changeRenderDevice } from './giPreferences'
import { emptyScene } from '../../defaults'
import { newModelLayer, validateModel } from '../source/modelDefaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import '../../registry/bootstrap'

describe('Chorono Render settings contract', () => {
  it('persists the exclusive CPU transport profile and rejects unknown or unsafe combinations', () => {
    const transport = { ...defaultTransport, denoise:.8, temporal:true, adaptive:true, glossyMinSamples:1024, contact:{instanceId:'primary',nodeId:'n1',slotId:'p0',strength:.4} }
    const settings = { ...defaultModelRenderSettings(), device:'cpu' as const, transport }
    const scene = emptyScene(), layer = newModelLayer('model','asset')
    layer.model3d!.render = settings
    scene.layers.push(layer)
    expect(parseSceneJson(JSON.stringify(scene),true).layers[0].model3d?.render).toEqual(settings)
    expect(() => modelRenderCliArgs(settings)).toThrow(/Desktop/)
    expect(changeRenderDevice({...settings,device:'gpu'}).transport).toBeUndefined()
    expect(changeRenderDevice({...settings,shader:'toon'}).transport).toBeUndefined()
    expect(() => assertModelRenderSettings({...settings,device:'gpu'})).toThrow(/CPU/)
    expect(() => assertModelRenderSettings({...settings,width:2049,height:1080})).toThrow(/Invalid 3D render settings/)
    expect(() => assertModelRenderSettings({...settings,width:2048,height:2048})).not.toThrow()
    for (const patch of [{version:1},{maxBounces:5},{environmentSamples:0},{lightSamples:65},{guides:'clean'},
      {adaptive:false},{glossyMinSamples:0},{glossyMinSamples:2.5},{glossyMinSamples:4097},{glossyMinSamples:undefined},
      {denoise:NaN},{temporal:1},{temporal:undefined},{denoise:0},{contact:{}},{sobol:1},{extra:true}])
      expect(() => assertModelRenderSettings({...settings, transport:{...transport,...patch}} as typeof settings)).toThrow()
  })
  it('opts in to WebGL geometry contours without migrating existing ramp jobs', () => {
    const base=defaultModelRenderSettings()
    expect(base.toonProfile).toBe('ramp')
    const job={...base,shader:'toon',toonProfile:'geometry'} as const
    expect(modelRenderCliArgs(job).slice(-2)).toEqual(['--toon-profile','geometry'])
    expect(modelRenderCliArgs({...job,device:'cpu'})).not.toContain('geometry')
  })
  it('round trips Desktop temporal and reference controls and rejects unsupported requests',()=>{
    const history={version:1,method:'ink-coverage',weight:.6,relativeDepth:.01,normalDegrees:20} as const
    const reference={samples:8,seed:4294967295,maxDistance:10,saturation:.9,shadowMix:.5}
    const toonGI={enabled:true,quality:'reference',strength:0,reference} as const
    const settings={...defaultModelRenderSettings(),device:'cpu',shader:'toon',samples:8,history,toonGI} as const
    const scene=emptyScene(), layer=newModelLayer('model','asset')
    layer.model3d!.render=settings
    scene.layers.push(layer)
    expect(parseSceneJson(JSON.stringify(scene),true).layers[0].model3d?.render).toEqual(settings)
    expect(()=>modelRenderCliArgs(settings)).toThrow(/Desktop/)
    for(const patch of [{device:'gpu'},{samples:1},{history:{...history,weight:1}},
      {toonGI:{...toonGI,reference:{...reference,samples:257}}},{toonGI:{...toonGI,strength:4.1}}]){
      expect(()=>assertModelRenderSettings({...settings,...patch} as typeof settings)).toThrow()
    }
  })
  it('keeps Toon GI opt-in, bounded and limited to compatible output profiles', () => {
    const cpu = { ...defaultModelRenderSettings(), device: 'cpu', shader: 'toon' } as const
    const toonGI = { enabled: true, quality: 'high', strength: 8 } as const
    expect(modelRenderCliArgs({ ...cpu, toonGI }).slice(-4)).toEqual(['--gi-quality', 'high', '--gi-strength', '8'])
    expect(modelRenderCliArgs({ ...cpu, toonGI: { ...toonGI, enabled: false } })).toEqual(modelRenderCliArgs(cpu))
    const gpu = { ...cpu, device: 'gpu', toonGI } as const
    const expected = ['--gi-quality', 'high', '--gi-strength', '8']
    for (const toonProfile of ['ramp', 'geometry'] as const) {
      expect(modelRenderCliArgs({ ...gpu, toonProfile }).slice(-6)).toEqual(['--toon-profile', toonProfile, ...expected])
      expect(activeToonGI({ ...gpu, toonProfile }, 'gpu-webgl2')).toEqual({ quality: 'high', strength: 8 })
    }
    for (const toonProfile of ['legacy', 'material'] as const) {
      expect(modelRenderCliArgs({ ...gpu, toonProfile })).not.toContain('--gi-quality')
      expect(modelRenderCliArgs({ ...cpu, toonGI, toonProfile }).slice(-4)).toEqual(expected)
    }
    for (const renderer of ['gpu-webgpu-clustered', 'gpu-webgpu-chorono', 'cpu-embree'])
      expect(activeToonGI(gpu, renderer)).toBeUndefined()
    expect(modelRenderCliArgs({ ...gpu, shader: 'pbr' })).not.toContain('--gi-quality')
    expect(modelRenderCliArgs({ ...gpu, toonGI: { ...toonGI, enabled: false } })).not.toContain('--gi-quality')
    expect(modelRenderCliArgs({ ...cpu, toonGI, shader: 'pbr' })).not.toContain('--gi-quality')
    for (const bad of [{ strength: 13 }, { strength: NaN }, { strength: 0 }, { extra: 1 }, { enabled: 1 }, { quality: 'ultra' }])
      expect(() => assertModelRenderSettings({ ...cpu, toonGI: { ...toonGI, ...bad } } as typeof cpu)).toThrow()
    const scene = emptyScene(), layer = newModelLayer('model', 'asset')
    layer.model3d!.render = { ...cpu, toonGI }
    scene.layers.push(layer)
    expect(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d?.render?.toonGI).toEqual(toonGI)
  })

  it('uses the portable GPU PBR sliders and High AA for live draws', () => {
    const scene = emptyScene(), layer = newModelLayer('model', 'asset')
    const saved = { ...defaultModelRenderSettings(), antiAliasing: 'high', pbrExposure: 1.25,
      pbrAmbient: .15, pbrDirectional: 1.4, pbrEnvironment: .8 } as const
    layer.model3d!.render = saved
    scene.layers.push(layer)
    const reopened = parseSceneJson(JSON.stringify(scene), true)
    expect(liveGpuPbrSettings(reopened.layers[0].model3d?.render)).toMatchObject(saved)
    expect(liveGpuPbrSettings({ ...saved, device: 'cpu' })).toEqual({ antiAliasing: 'standard', ...balancedPbrLighting })
    expect(liveGpuPbrSettings({ ...saved, shader: 'toon' })).toEqual({ antiAliasing: 'standard', ...balancedPbrLighting })
  })

  it('maps only the CLI options used by the selected device and shader', () => {
    const base = defaultModelRenderSettings()
    const gpu = modelRenderCliArgs(base).join(' ')
    expect(gpu).toContain('--device gpu --shader pbr')
    expect(gpu).toContain('--pbr-exposure -0.35')
    expect(gpu).not.toContain('--samples')
    expect(gpu).not.toContain('--toon-profile')
    const toon = modelRenderCliArgs({ ...base, shader: 'toon', toonProfile: 'material' }).join(' ')
    expect(toon).toContain('--toon-profile material')
    expect(toon).not.toContain('--pbr-')
    const cpu = modelRenderCliArgs({ ...base, device: 'cpu', shader: 'toon', samples: 48 }).join(' ')
    expect(cpu).toContain('--samples 48 --threads 0')
    expect(cpu).not.toContain('--toon-profile')
  })
  it('rejects unknown or out-of-range renderer source before CLI launch', () => {
    const base = defaultModelRenderSettings()
    expect(() => assertModelRenderSettings(base)).not.toThrow()
    expect(() => assertModelRenderSettings({ ...base, width: 4096 })).toThrow(/render settings/)
    expect(() => assertModelRenderSettings({ ...base, pbrExposure: Number.NaN })).toThrow(/render settings/)
    expect(() => assertModelRenderSettings({ ...base, extra: '--output /tmp' } as typeof base)).toThrow(/render settings/)
  })
  it('keeps the optional preset through portable scene save/open', () => {
    const scene = emptyScene(), layer = newModelLayer('model', 'asset')
    layer.model3d!.render = { ...defaultModelRenderSettings(), device: 'cpu', shader: 'toon', samples: 48 }
    scene.layers.push(layer)
    validateModel(layer.model3d!)
    const reopened = parseSceneJson(JSON.stringify(scene), true)
    expect(reopened.layers[0].model3d?.render).toEqual(layer.model3d!.render)
  })
  it('keeps the real-time engine separate from the still request', () => {
    const scene = emptyScene(), layer = newModelLayer('model', 'asset')
    expect(layer.model3d!.realtimeEngine).toBeUndefined()
    layer.model3d!.realtimeEngine = 'gpu-webgpu-clustered'
    layer.model3d!.render = { ...defaultModelRenderSettings(), device: 'cpu' }
    scene.layers.push(layer)
    const model = parseSceneJson(JSON.stringify(scene), true).layers[0].model3d!
    expect(model.realtimeEngine).toBe('gpu-webgpu-clustered')
    expect(modelRenderCliArgs(model.render!)).toEqual(modelRenderCliArgs(layer.model3d!.render))
    expect(() => validateModel({ ...model, realtimeEngine: 'cpu-embree' as typeof model.realtimeEngine }))
      .toThrow(/real-time 3D engine/)
  })
})
