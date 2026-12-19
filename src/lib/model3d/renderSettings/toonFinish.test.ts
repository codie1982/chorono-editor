import { it,expect } from 'vitest'
import { defaultToonFinish, toonProcessing } from './toonFinish'
import { assertModelRenderSettings, defaultInkHistory, defaultModelRenderSettings, modelRenderCliArgs } from './modelRenderSettings'
import { defaultDiffuseGI,changeRenderDevice } from './giPreferences'

const s={...defaultModelRenderSettings(),shader:'toon' as const,device:'cpu' as const,samples:2,
  toonFinish:{...defaultToonFinish,giHistory:.5}}
it('retains authored controls but only submits supported local CPU passes',()=>{
  assertModelRenderSettings(JSON.parse(JSON.stringify(s)))
  expect(toonProcessing(s)).toEqual({toonAA:{shadowWidthPx:1.5,outline:true,normalBlend:0,terminator:false}})
  const gi={...s,gi:defaultDiffuseGI}
  expect(toonProcessing(gi)?.toonAA).not.toHaveProperty('giHistory')
  expect(toonProcessing({...gi,history:defaultInkHistory})).toMatchObject({
    giDenoiser:{strength:.8},toonAA:{giSamples:8,giHistory:.5}})
  expect(changeRenderDevice({...s,device:'gpu'}).toonFinish).toBeUndefined()
  expect(()=>modelRenderCliArgs(s)).toThrow(/Desktop/)
})
it('blocks invalid budgets and keys before a job starts',()=>{
  for(const patch of [{giSamples:1},{giSamples:33},{giHistory:1},{denoise:NaN},{look:'custom'},{compactBeauty:1},{passes:[]}])
    expect(()=>assertModelRenderSettings({...s,toonFinish:{...s.toonFinish,...patch} as typeof s.toonFinish})).toThrow()
  expect(()=>assertModelRenderSettings({...s,samples:1})).toThrow()
})
