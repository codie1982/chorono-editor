import { videoProfile } from '../../../../packages/desktop/render/videoProfiles.cjs'
import type { VideoDelivery } from '../choronoRender/videoDelivery'
import { streamDesktopMovie, type DesktopFrameStream } from './DesktopFrameStream'
import { resolveSequenceFramePlan, videoDurationWarning } from '../sequence/SequenceFramePlan'
import { mixForVideo } from './videoMix'
import type { ChronoScene } from '../../types'
import { assetSourcePool } from '../../asset/sources'
import { OutputResources, editorOutputResources, type OutputScope } from '../resources'
import { postSequence, type ChoronoRenderStatus } from '../choronoRender/ChoronoRenderBridge'
import { renderSequenceOutput, type SequenceExportOptions, type SequenceProgress, type SequenceExportResult } from '../sequence/SequenceExportEngine'

/** Size/rate bounds shared by Render Settings and the request. An incompatible
 * MP4 target retains the already supported PNG-sequence route. */
export function integratedVideoLimit(width:number,height:number,fps:number,frames:number):string|undefined {
  if (width < 32 || height < 32 || width > 4096 || height > 4096) return 'Video accepts dimensions from 32 to 4096 pixels.'
  if (width % 2 || height % 2) return 'Video requires even pixel dimensions.'
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) return 'Video requires a frame rate between 1 and 120 FPS.'
  if (frames > 1800) return 'Video accepts at most 1,800 frames.'
}

interface VideoOptions extends Omit<SequenceExportOptions,'format'> {
  fps: number
  /** When omitted the caller explicitly requested PNG sequence. */
  encoder?: ChoronoRenderStatus
  /** Explicit profiles fail closed. Legacy requests retain PNG recovery. */
  delivery?:Omit<VideoDelivery,'durationMs'>
  /** Optional desktop transport for large, explicitly requested movies. */
  frameStream?:DesktopFrameStream
  onFinishing?: () => void
  title?: string
  /** A caller-owned, already sampled PNG stream, e.g. a Desktop render job. */
  prepared?:{width:number;height:number;sequence:SequenceExportResult}
}

/** Validate the explicit encoder and audio contract before allocating frames
 * or mixing. Legacy automatic delivery can still recover a PNG archive. */
export function checkedVideoProfile(encoder: ChoronoRenderStatus | undefined, delivery?: VideoOptions['delivery']) {
  const format=delivery?.format??'mp4'
  const selected=videoProfile(format,delivery)
  if(delivery) {
    const supported=encoder?.profiles?.find(p=>p.format===format&&p.codec===selected.codec)
    if(!encoder?.integrated||!encoder.available||!supported||delivery.sampleRate&&!supported.audio)
      throw new Error('Requested video or audio profile unavailable. Choose PNG sequence or another profile.')
    if(delivery.sampleRate&&format==='webm'&&delivery.sampleRate!==48000)throw new Error('WebM audio requires 48 kHz.')
  }
  return { format, selected }
}

/** Render once or consume a caller-owned PNG archive in the current scope.
 * Explicit video and audio settings must succeed as requested. Only legacy
 * callers recover the PNG archive on encoder failure. Abort publishes nothing. */
export async function renderVideoInScope(scene:ChronoScene,opts:VideoOptions,scope:OutputScope,signal?:AbortSignal,
  report?:SequenceProgress,maxBytes=128*1024**2){
  const start=opts.startTimeMs??0
  const durationMs=(opts.endTimeMs??scene.composition.durationMs)-start
  const delivery=opts.delivery?{...opts.delivery,durationMs}:undefined
  const { format, selected } = checkedVideoProfile(opts.encoder, delivery)
  const mix=delivery?.sampleRate?await mixForVideo(scene,start,durationMs,delivery.sampleRate,scope,signal):undefined
  /** Normalize the metadata and diagnostics for both integrated transports. */
  function movieOutput(blob:Blob,frameCount:number,warnings:string[]) {
    const timing=delivery&&videoDurationWarning(durationMs,frameCount,opts.fps)
    return {blob,artifact:format,frameCount:frameCount,codec:selected.codec,
      audio:mix?{sampleRate:mix.sampleRate,channels:mix.channels,frames:mix.frames}:undefined,
      filename:`${scene.composition.id||'scene'}.${format}`,warnings:[...warnings,...(mix?.warnings??[]),...(timing?[timing]:[]),
        ...(!mix&&scene.layers.some(layer=>layer.type==='audio'||(layer.type==='video'&&!layer.video?.muted))?['Output contains video only. Export audio separately.']:[])]}
  }
  const scale=Math.max(1,opts.scale??1)
  const width=opts.prepared?.width??Math.round(scene.composition.width*scale)
  const height=opts.prepared?.height??Math.round(scene.composition.height*scale)
  const maxArchiveBytes=maxBytes-(mix?.bytes.byteLength??0)
  const frames={...opts,...(delivery?{endTimeMs:start+durationMs}:{}),format:'png' as const}
  if(delivery&&opts.frameStream&&!opts.prepared){
    const plan=resolveSequenceFramePlan(scene.composition.durationMs,opts.fps,frames,1800)
    const problem=integratedVideoLimit(width,height,opts.fps,plan.frameCount)
    if(problem)throw new Error(problem)
    if(width*height*plan.frameCount*4>maxArchiveBytes){
      const video=await streamDesktopMovie(opts.frameStream,scene,frames,plan,
        {...delivery,version:1,width,height,fps:opts.fps,frameCount:plan.frameCount,audio:mix?.bytes,maxBytes},
        scope,signal,report)
      return movieOutput(video.blob,video.frameCount,video.warnings)
    }
  }
  const sequence=opts.prepared?.sequence??await renderSequenceOutput(scene,frames,scope,signal,report,maxArchiveBytes)
  let reason=opts.encoder?.available
    ? integratedVideoLimit(width,height,opts.fps,sequence.frameCount)
    : opts.encoder?.message
  if(delivery&&reason)throw new Error(reason)
  if(opts.encoder?.available&&!reason){
    try{
      opts.onFinishing?.()
      const title=opts.title??(scene.composition.id.trim()||'Chorono 2D scene')
      const response=await postSequence(sequence.blob,{title,fps:opts.fps,intent:'mp4'},signal,delivery,mix?.bytes)
      if(!response.ok){
        const body=await response.json() as {error?:string}
        throw new Error(body.error??'Integrated Chorono Render could not finish video.')
      }
      const bytes=Number(response.headers.get('content-length'))
      if(response.headers.get('content-type')!==selected.mime||
        delivery&&(response.headers.get('x-chorono-codec')!==selected.codec||
          response.headers.get('x-chorono-audio')!==String(delivery.sampleRate??0))||response.headers.get('x-chorono-frames')!==String(sequence.frameCount)
        ||!Number.isSafeInteger(bytes)||bytes<32||bytes>maxBytes){
        await response.body?.cancel()
        throw new Error('Integrated video exceeded the delivery limit or returned invalid metadata.')
      }
      let nativeStarted=false
      const blob=await scope.prepare(bytes,()=>{nativeStarted=true;return response.blob()},value=>{
        if(value.size!==bytes)throw new Error('Integrated video length did not match its response.')
        return value.size
      },()=>{},'derived',signal).catch(async error=>{if(!nativeStarted)await response.body?.cancel();throw error})
      return movieOutput(blob.value,sequence.frameCount,sequence.warnings)
    }catch(error){
      scope.check(signal)
      if(delivery)throw error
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
