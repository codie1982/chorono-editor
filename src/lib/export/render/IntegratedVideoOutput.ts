import type { ChronoScene } from '../../types'
import { assetSourcePool } from '../../asset/sources'
import { OutputResources, editorOutputResources, type OutputScope } from '../resources'
import { postSequence, type ChoronoRenderStatus } from '../choronoRender/ChoronoRenderBridge'
import { renderSequenceOutput, type SequenceExportOptions, type SequenceProgress } from '../sequence/SequenceExportEngine'

/** Size/rate bounds shared by Render Settings and the request. An incompatible
 * MP4 target retains the already supported PNG-sequence route. */
export function integratedVideoLimit(width:number,height:number,fps:number,frames:number):string|undefined {
  if (width < 32 || height < 32 || width > 4096 || height > 4096) return 'MP4 accepts dimensions from 32 to 4096 pixels.'
  if (width % 2 || height % 2) return 'MP4 requires even pixel dimensions.'
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) return 'MP4 requires an integer frame rate between 1 and 120 FPS.'
  if (frames > 1800) return 'MP4 accepts at most 1,800 frames.'
}

interface VideoOptions extends Omit<SequenceExportOptions,'format'> {
  fps: number
  /** When omitted the caller explicitly requested PNG sequence. */
  encoder?: ChoronoRenderStatus
  onFinishing?: () => void
  title?: string
}

/** Render once. Integrated finishing consumes the bounded PNG archive. A
 * failed or unsupported encode uses that same archive as the fallback. Abort
 * propagates and publishes neither artifact. Scope owns all returned data. */
export async function renderVideoInScope(scene:ChronoScene,opts:VideoOptions,scope:OutputScope,signal?:AbortSignal,
  report?:SequenceProgress,maxBytes=128*1024**2){
  const sequence=await renderSequenceOutput(scene,{...opts,format:'png'},scope,signal,report,maxBytes)
    const scale=Math.max(1,opts.scale??1)
    let reason=opts.encoder?.available
      ? integratedVideoLimit(Math.round(scene.composition.width*scale),Math.round(scene.composition.height*scale),opts.fps,sequence.frameCount)
      : opts.encoder?.message
    if(opts.encoder?.available&&!reason){
      try{
        opts.onFinishing?.()
        const title=opts.title??(scene.composition.id.trim()||'Chorono 2D scene')
        const response=await postSequence(sequence.blob,{title,fps:opts.fps,intent:'mp4'},signal)
        if(!response.ok){
          const body=await response.json() as {error?:string}
          throw new Error(body.error??'Integrated Chorono Render could not finish MP4.')
        }
        const bytes=Number(response.headers.get('content-length'))
        if(response.headers.get('content-type')!=='video/mp4'||response.headers.get('x-chorono-frames')!==String(sequence.frameCount)
          ||!Number.isSafeInteger(bytes)||bytes<32||bytes>maxBytes){
          await response.body?.cancel()
          throw new Error('Integrated MP4 exceeded the delivery limit or returned invalid metadata.')
        }
        let nativeStarted=false
        const blob=await scope.prepare(bytes,()=>{nativeStarted=true;return response.blob()},value=>{
          if(value.size!==bytes)throw new Error('Integrated MP4 length did not match its response.')
          return value.size
        },()=>{},'derived',signal).catch(async error=>{if(!nativeStarted)await response.body?.cancel();throw error})
        return {blob:blob.value,artifact:'mp4' as const,frameCount:sequence.frameCount,
          filename:`${scene.composition.id||'scene'}.mp4`,warnings:[...sequence.warnings,
            ...(scene.layers.some(layer=>layer.type==='audio'||(layer.type==='video'&&!layer.video?.muted))?['MP4 contains video only. Export audio separately.']:[])]}
      }catch(error){
        scope.check(signal)
        reason=error instanceof Error?error.message:String(error)
      }
    }
    return {...sequence,artifact:'png-sequence' as const,
      warnings:reason?[...sequence.warnings,`${reason} Downloaded PNG sequence instead.`]:sequence.warnings}
}

/** Application-owned output lease shared by Render Settings and downloads. */
export function acquireIntegratedVideo(scene:ChronoScene,opts:VideoOptions,
  execution:{signal?:AbortSignal;resources?:OutputResources}={},report?:SequenceProgress){
  return assetSourcePool.withAssets(scene.assets,()=>(execution.resources??editorOutputResources).run(
    (scope,signal)=>renderVideoInScope(scene,opts,scope,signal,report),execution))
}
