import { expect, it } from 'vitest'
import { assertModelRenderSettings, defaultModelRenderSettings, defaultReferenceGI, type ModelRenderSettings } from './modelRenderSettings'
import { changeRenderDevice, chooseGI, rememberedGI } from './giPreferences'

it.each([4, 8])('keeps %d× probes and separate CPU controls across device changes and reopening', strength => {
  const source: ModelRenderSettings = { ...defaultModelRenderSettings(), toonGI: {enabled:true,quality:'balanced',strength}, shader:'toon',device:'gpu' }
  const reference = chooseGI({...source,device:'cpu'}, 'reference')
  reference.toonGI = {enabled:true, quality:'reference', strength:2, reference:{...defaultReferenceGI, seed:555}}
  const diffuse = chooseGI(reference, 'diffuse')
  const disabled = chooseGI(diffuse, 'diffuse', false)
  expect(disabled.gi).toBeUndefined()
  expect(rememberedGI(disabled).selected).toBe('diffuse')
  const restored = chooseGI(JSON.parse(JSON.stringify(disabled)), 'diffuse')
  assertModelRenderSettings(restored)
  const gpu = changeRenderDevice({...restored,device:'gpu', history:{
    version:1,method:'ink-coverage',weight:.6,normalDegrees:20,relativeDepth:.01,
  }})
  expect(gpu.history).toBeUndefined()
  assertModelRenderSettings(gpu)
  expect(gpu.toonGI).toEqual(source.toonGI)
  expect(chooseGI({...gpu,device:'cpu'}, 'reference').toonGI).toEqual(reference.toonGI)
  expect(source.giPreferences).toBeUndefined()
  expect(restored.gi?.bounces).toBe(2)
})
it('rejects conflicting integrators, bad archived settings and invalid numeric parameters', () => {
  const cpu = chooseGI({...defaultModelRenderSettings(),device:'cpu'}, 'diffuse')
  for (const change of [{extra:1},{version:2},{enabled:false},{bounces:1.5},{seed:-1},{intensity:Infinity},{toonCap:'1'},{colorBleed:NaN}])
    expect(()=>assertModelRenderSettings({...cpu,gi:{...cpu.gi!,...change} as typeof cpu.gi})).toThrow()
  expect(()=>assertModelRenderSettings({...cpu,device:'gpu'})).toThrow()
  expect(()=>assertModelRenderSettings({...cpu,toonGI:{quality:'eco',strength:1,enabled:true}})).toThrow()
  expect(()=>assertModelRenderSettings({...cpu,giPreferences:{version:1,selected:'probe',bad:2} as never})).toThrow()
})
