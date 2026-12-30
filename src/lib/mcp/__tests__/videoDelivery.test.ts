import {expect,it} from 'vitest'
import {validateToolCall} from '../catalog'
import {deliveryRange,inspectDelivery} from '../videoDelivery'
import {videoMixStatus} from '../../export/render/videoMix'
import {emptyScene} from '../../defaults'

it('publishes supported video, sequence and owned output fields',async()=>{
  const args={intent:'video',container:'mov',codec:'hevc',quality:'high',startTimeMs:2000,endTimeMs:5000,
    includeAudio:true,sampleRate:44100}
  await validateToolCall('render_2d',args)
  expect(inspectDelivery(args)).toMatchObject({format:'mov',codec:'hevc',sampleRate:44100})
  expect(deliveryRange(args,8000,24,true).frameCount).toBe(72)
  const retained={intent:'video',container:'png-sequence',renderJobIds:['01234567-1234-1234-1234-0123456789ab'],
    renderSource:'layer',renderClipId:'subject',expectedOutputRevision:'snapshot'}
  await validateToolCall('render_2d',retained)
  expect(inspectDelivery(retained,true)).toBeUndefined()
  expect(()=>inspectDelivery(retained)).toThrow(/authorized/)
  await expect(validateToolCall('render_2d',{...args,codec:'x265'})).rejects.toThrow()
})
it('rejects mixed options and invalid ranges before allocating',()=>{
  for(const args of [{codec:'vp9',container:'mp4'},{quality:'high',bitrateKbps:800},
    {sampleRate:44100},{includeAudio:true,container:'png-sequence'},{codec:'h264',backend:'builtin'}])
    expect(()=>inspectDelivery({intent:'video',...args})).toThrow()
  expect(()=>deliveryRange({endTimeMs:3001},3000,24,true)).toThrow()
  expect(()=>deliveryRange({},20000,24,true)).toThrow()
  expect(inspectDelivery({intent:'video'})).toBeUndefined()
  expect(deliveryRange({},3000,30000/1001,true).frameCount).toBe(90)
})
it('requires audible source material and does not promise video soundtrack decoding',()=>{
  const scene=emptyScene()
  scene.layers=[]
  expect(videoMixStatus(scene,0,1000).error).toMatch(/unmuted/)
  scene.layers.push({id:'clip',type:'video',video:{assetId:'input'}} as typeof scene.layers[number])
  expect(videoMixStatus(scene,0,1000).error).toMatch(/soundtrack/)
})

it('plans file output without lifting inline limits or granting filesystem arguments',async()=>{
  const {planDelivery}=await import('../videoDelivery')
  const args={intent:'video',container:'mp4',encodingMethod:'direct',previewOnly:true,measurePerformance:true}
  await validateToolCall('render_2d',args)
  expect(planDelivery(args,600000,30,3840,2160,{explicit:true,sampleRate:48000}).summary)
    .toMatchObject({frameCount:18000,audioBytes:115200044,frameBytes:33177600})
  expect(planDelivery(args,720000,24,3840,2160,{explicit:true,sampleRate:48000}).summary)
    .toMatchObject({frameCount:17280,audioBytes:138240044})
  expect(()=>planDelivery(args,720001,29.97,3840,2160,{explicit:true})).toThrow(/720/)
  await validateToolCall('render_2d',{...args,encodingMethod:'saved',repairFromFrame:86400})
  await expect(validateToolCall('render_2d',{...args,encodingMethod:'saved',repairFromFrame:86401})).rejects.toThrow()
  expect(()=>planDelivery({},600000,30,3840,2160)).toThrow(/pixel/)
  expect(()=>inspectDelivery({...args,repairFromFrame:2})).toThrow(/saved/)
  expect(()=>inspectDelivery({...args,previewOnly:false})).toThrow(/previewOnly/)
  expect(()=>inspectDelivery(args,true)).toThrow(/Desktop/)
  await expect(validateToolCall('render_2d',{...args,path:'/tmp/output'})).rejects.toThrow()
})
