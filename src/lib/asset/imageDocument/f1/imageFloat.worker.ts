import type { LayeredImageDocument } from '../types'
import type { WorkerReply } from '../../../resources/jobs/OneShotWorkerClient'
import { FloatImageEvaluator, type FloatImageStage } from './floatEvaluator'
import { FloatImageMemory } from './floatMemory'
import type { ImageRasterSources } from './floatRaster'
import type { ImageCoverage } from './coverage'
import { gaussianBlur } from './sampling'

export type FloatImageRequest = {
  kind:'frame'
  document:LayeredImageDocument
  frame:string
  stage:FloatImageStage
  sources:ImageRasterSources
  workingBytes:number
}|{kind:'feather';coverage:ImageCoverage;sigma:number;workingBytes:number}
export type FloatImageReply=Uint8ClampedArray|Float32Array

/** Job-scoped float evaluator. The host admits input bytes and scratch before
 * cloning; cancelling or timing out terminates this worker and its buffers. */
self.onmessage=(event:MessageEvent<FloatImageRequest>)=>{
  const request=event.data
  const memory=new FloatImageMemory(request.workingBytes)
  let reply:WorkerReply<FloatImageReply>
  try{
    if(request.kind==='feather'){
      const {values,width,height}=request.coverage
      reply={kind:'result',result:gaussianBlur(values,width,height,1,request.sigma,'transparent',memory)}
    }else{
      const {document,frame,stage,sources}=request
      const pixels=new Uint8ClampedArray(document.width*document.height*4)
      new FloatImageEvaluator(document,frame,sources,memory).write(pixels,stage)
      reply={kind:'result',result:pixels}
    }
  }catch(error){reply={kind:'error',message:error instanceof Error?error.message:String(error)}}
  finally{memory.dispose()}
  self.postMessage(reply)
}
