import { compositionRevision } from '../../model3d/render/renderOutputEdit'
import { deliveryComposition } from '../../model3d/render/deliverySource'
import { renderCompositionFrame,renderCompositionLength,validateRenderComposition } from '../../model3d/render/renderComposition'
import { compositionPng,drawRenderComposition } from '../../../components/detail/model3d/drawRenderComposition'
import { acquireOutputCanvas,type OutputScope } from '../../export/resources'
import { ZipWriter } from '../../export/sequence/ZipWriter'
import { probeChoronoRender } from '../../export/choronoRender/ChoronoRenderBridge'
import type { MCPHost } from '../editor'
import type { JsonObject } from '../protocol'
import { deliverVideo,planDelivery,checkMoviePlan,inspectDelivery,maxDelivery } from '../videoDelivery'
import { lookupDesktopRender,type DesktopRenderRef } from './desktopRender'

/** Export a verified retained job or layer without changing the edit or
 * prompting for paths. Every sampled job, including a hidden mask, must be
 * authorized by the same client and document. Recheck before publication. */
export async function exportDesktopRender(host:MCPHost,refs:DesktopRenderRef[],args:JsonObject,scope:OutputScope,
  signal:AbortSignal,guard:()=>void) {
  const video=inspectDelivery(args,true)
  const {api,scope:location,job}=await lookupDesktopRender(host,refs[0])
  if(refs.some(ref=>ref.projectKey!==location[0]||ref.layerId!==location[1]||ref.documentEpoch!==refs[0].documentEpoch))
    throw new Error('Choose outputs from the same scene.')
  const ids=new Set(refs.map(ref=>ref.outputId))
  const jobs=new Map((await api.list(...location)).filter(j=>j.state==='completed').map(j=>[j.id,j]))
  if(Array.from(ids).some(id=>!jobs.has(id)))throw new Error('Choose completed jobs.')
  const check=async()=>{
    const edit=await api.getComposition(...location)
    guard()
    if(compositionRevision(edit)!==args.expectedOutputRevision)throw new Error('Read the current outputRevision.')
    return edit
  }
  const edit=await check()
  const original=args.renderSource==='original'
  if(original?refs.length!==1:!edit)throw new Error('Choose one original render or a saved composition.')
  const lane=edit?.layers.find(layer=>layer.clips.some(c=>c.id===args.renderClipId&&c.jobId===job.id))
  if(args.renderSource==='layer'&&!lane)throw new Error('Choose a clip belonging to the first job.')
  const snapshot=!original&&edit?deliveryComposition(edit,lane?.id):undefined
  if(snapshot)validateRenderComposition(snapshot,jobs)
  const fps=snapshot?.fps??job.fps
  const total=snapshot?renderCompositionLength(snapshot,jobs):job.frameCount
  const duration=total*1000/fps
  const {width,height}=job.settings
  const {summary:plan}=planDelivery(args,duration,fps,width,height,{explicit:true})
  const first=Math.round(plan.startTimeMs*fps/1000)
  if(Math.abs(first*1000/fps-plan.startTimeMs)>1e-6||first+plan.frameCount>total)
    throw new Error('Start on an output frame boundary.')
  const status=video?await probeChoronoRender(signal):{available:false,message:''}
  checkMoviePlan(status, video, plan)
  if (snapshot) {
    for (let i = 0; i < plan.frameCount; i++)
      if (renderCompositionFrame(snapshot, jobs, first + i).some(frame => !ids.has(frame.jobId) || (frame.mask && !ids.has(frame.mask.jobId))))
        throw new Error('Include every sampled job in renderJobIds.')
  }
  if (args.previewOnly) {
    await check()
    return { ...plan, previewOnly: true, outputRevision: args.expectedOutputRevision, renderSource: args.renderSource }
  }
  const canvas=acquireOutputCanvas(scope,width,height)
  const zip=new ZipWriter({scope,maxBytes:maxDelivery})
  const read=(id:string,index:number,variant?:import('../../model3d/render/renderComposition').FrameVariant)=>{
    if(!ids.has(id))throw new Error('Include every sampled job in renderJobIds.')
    return api.frame(...location,id,index,variant)
  }
  try {
    for(let i=0;i<plan.frameCount;i++) {
      guard()
      const index=first+i
      const frames=snapshot?renderCompositionFrame(snapshot,jobs,index):[{jobId:job.id,index}]
      await drawRenderComposition(canvas.canvas,frames,read,signal,!!video)
      const png=await compositionPng(canvas.canvas)
      await zip.addBlob('frame_'+String(i+1).padStart(4,'0')+'.png',new Blob([new Uint8Array(png)]),signal)
    }
    const blob=scope.adopt(zip.finishOwned()).value
    const result=await deliverVideo(host.editor.getScene(),args,status,scope,signal,{width,height,fps,duration,
      sequence:{blob,frameCount:plan.frameCount,filename:'frames.zip',warnings:[]}})
    await check()
    return {...result,outputRevision:args.expectedOutputRevision,renderSource:args.renderSource}
  }finally{canvas.release();zip.dispose()}
}
