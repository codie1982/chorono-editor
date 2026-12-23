import type { ChronoScene } from '../../types'
import type { OutputScope } from '../resources'
import type { VideoDelivery } from '../choronoRender/videoDelivery'
import { renderAudioMixInScope } from '../../audio/audioRender'
import { renderSequenceFrames,type SequenceExportOptions,type SequenceProgress } from '../sequence/SequenceExportEngine'
import { resolveSequenceFramePlan,sequenceFrameTimeMs,videoDurationWarning } from '../sequence/SequenceFramePlan'
import { movieLimit, MOVIE_FRAMES, MOVIE_SECONDS } from '../../../../packages/desktop/render/moviePlan.cjs'
import { videoMixStatus } from './videoMix'
import { estimateMovie, sampleWindows, type MovieSample } from './MovieEstimate'

export interface MovieOptions extends Omit<SequenceExportOptions,'format'> {
  method:'saved'|'direct'
  fps:number
  startTimeMs:number
  endTimeMs:number
  delivery:Omit<VideoDelivery,'durationMs'>
  name?:string
  repairFrom?:number
  onFinishing?:()=>void
}

interface MovieRequest extends VideoDelivery {
  version:2
  destination:'sample'|'picker'|'exports'
  sourceKey:string
  width:number
  height:number
  frameCount:number
  fps:number
  startTimeMs:number
  method:MovieOptions['method']
  repairFrom?:number
  name?:string
}

export interface RecoveryInfo { path:string; frames:number; bytes:number }
interface MovieResult extends Pick<MovieSample,'movieBytes'|'audioBytes'|'stagedBytes'|'encodeMs'|'verifyMs'> {
  frameCount:number; format:VideoDelivery['format']; codec:string; path?:string; name:string
  sampleRate?:number; audioFrames?:number
}

/** File operations use native tokens. Only the native picker and broker can
 * choose a destination. Movie bytes never cross this API. */
export interface DesktopMovieFile {
  beginMovieFile(request:MovieRequest):Promise<{token:string;resume:number;directory?:string}|null>
  putComposite(token:string,index:number,bytes:Uint8Array,timeMs?:number):Promise<void>
  putMovieAudio(token:string,offset:number,bytes:Uint8Array):Promise<void>
  finishMovieFile(token:string):Promise<MovieResult>
  cancelExport(token?:string):Promise<void>
  movieRecovery(key:string,action:'read'|'clear'):Promise<RecoveryInfo>
  movieRecovery(key:string,action:'preview',index:number):Promise<string>
}

/** Identify visual inputs separately from the video codec. Embedded sources
 * include their bytes. Replaced blob URLs safely invalidate old receipts.
 * Mutable external assets force regeneration even if their URL did not change. */
export async function movieSourceKey(scene:ChronoScene,opts:Pick<MovieOptions,'fps'|'scale'|'background'|'profile'|'startTimeMs'|'endTimeMs'>) {
  const {fps,scale,background,profile,startTimeMs,endTimeMs}=opts
  const data=JSON.stringify(['movie-v2',scene,fps,scale,background,profile,startTimeMs,endTimeMs])
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

/** Each independently owned WAV uses a common integer sample clock. Whole
 * 10-second strides keep both rates exact. Silent windows are permitted. */
async function sendAudio(host:DesktopMovieFile,token:string,scene:ChronoScene,request:MovieRequest,
  scope:OutputScope,signal:AbortSignal|undefined,warnings:Set<string>) {
  const {sampleRate,startTimeMs,durationMs}=request
  if(!sampleRate)return
  const count=Math.ceil(durationMs*sampleRate/1000)
  for(let offset=0;offset<count;offset+=sampleRate*10){
    const part=scope.child()
    try{
      const samples=Math.min(count-offset,sampleRate*10)
      const mix=await renderAudioMixInScope(scene,{sampleRate,startMs:startTimeMs+offset*1000/sampleRate,
        durationMs:(samples-1e-6)*1000/sampleRate},part,signal)
      if(mix.frames!==samples)throw Error('Unexpected audio sample position.')
      if(mix.stats.clippedSamples)warnings.add('Audio clips at full scale. Reduce the master gain.')
      await host.putMovieAudio(token,offset,mix.bytes)
    }finally{part.dispose()}
  }
}

/** Render a single file or disposable measurement. The existing output job
 * holds all media pins. The host acknowledges each frame before more work,
 * aborting and awaiting native cleanup if any part fails. */
export async function movieFileInScope(host:DesktopMovieFile,scene:ChronoScene,opts:MovieOptions,
  destination:MovieRequest['destination'],scope:OutputScope,signal?:AbortSignal,report?:SequenceProgress) {
  const {fps,startTimeMs,endTimeMs,delivery,method,scale=1}=opts
  const plan=resolveSequenceFramePlan(scene.composition.durationMs,fps,{startTimeMs,endTimeMs},MOVIE_FRAMES)
  const width=Math.round(scene.composition.width*scale),height=Math.round(scene.composition.height*scale)
  const problem=movieLimit(width,height,fps,plan.frameCount,true)
  if(problem)throw Error(problem)
  if(endTimeMs-startTimeMs>MOVIE_SECONDS*1000)throw Error(`Use at most ${MOVIE_SECONDS} seconds.`)
  if(delivery.sampleRate&&destination!=='sample'){
    const status=videoMixStatus(scene,startTimeMs,endTimeMs,true)
    if(status.error)throw Error(status.error)
  }
  const mutable=scene.assets.some(a=>a.url&&!/^(data|blob):/.test(a.url))
  const request:MovieRequest={...delivery,version:2,destination,width,height,fps,startTimeMs,
    frameCount:plan.frameCount,durationMs:endTimeMs-startTimeMs,method,name:opts.name,
    sourceKey:method==='saved'?await movieSourceKey(scene,opts):'',
    repairFrom:method==='saved'&&mutable?0:opts.repairFrom}
  scope.check(signal)
  const start=performance.now()
  const session=await host.beginMovieFile(request)
  if(!session)throw Error('Movie save cancelled.')
  const {token,resume}=session
  const warnings=new Set<string>()
  if(mutable&&method==='saved')warnings.add('External assets require regeneration of saved frames.')
  const timing=videoDurationWarning(endTimeMs-startTimeMs,plan.frameCount,fps)
  if(timing)warnings.add(timing)
  let completed=false,cancelling:Promise<void>|undefined
  const abort=()=>{cancelling??=host.cancelExport(token).catch(()=>{})}
  signal?.addEventListener('abort',abort,{once:true})
  try{
    scope.check(signal)
    await sendAudio(host,token,scene,request,scope,signal,warnings)
    const composeStart=performance.now()
    const put=(i:number,bytes:Uint8Array)=>host.putComposite(token,i,bytes,sequenceFrameTimeMs(plan,i))
    const issues=await renderSequenceFrames(scene,{...opts,format:'png'},plan,scope,async(i,blob,frame)=>{
      const bytes=await frame.prepare(blob.size,()=>blob.arrayBuffer(),value=>value.byteLength,()=>{},'derived',signal)
      await put(i,new Uint8Array(bytes.value))
    },signal,report,{resume,target:{width,height},replay:scene.layers.some(l=>!!l.effects||l.type==='particleEmitter'||l.type==='video'),
      raw:method==='direct'?put:undefined})
    const composeMs=performance.now()-composeStart
    opts.onFinishing?.()
    const result=await host.finishMovieFile(token)
    completed=true
    scope.check(signal)
    if(result.frameCount!==plan.frameCount||result.format!==delivery.format||result.movieBytes<32||
        (destination!=='sample'&&!result.path))throw Error('Unexpected movie file receipt.')
    return {...result,composeMs,elapsedMs:performance.now()-start,frames:result.frameCount,
      reusedFrames:resume,recovery:session.directory,warnings:[...Array.from(warnings),...issues]}
  }finally{
    signal?.removeEventListener('abort',abort)
    if(!completed)abort()
    await cancelling
  }
}

/** Run independent, short windows through the chosen encoder. Do not publish
 * files or reuse production recovery frames for a benchmark. */
export async function sampleMovie(host:DesktopMovieFile,scene:ChronoScene,opts:MovieOptions,
  scope:OutputScope,signal?:AbortSignal,report?:SequenceProgress) {
  const plan=resolveSequenceFramePlan(scene.composition.durationMs,opts.fps,opts,MOVIE_FRAMES)
  if(opts.endTimeMs-opts.startTimeMs>MOVIE_SECONDS*1000)throw Error(`Use at most ${MOVIE_SECONDS} seconds.`)
  const windows=sampleWindows(plan.frameCount,opts.fps)
  const samples:MovieSample[]=[]
  for(const {index,count} of windows){
    const startTimeMs=sequenceFrameTimeMs(plan,index)
    const endTimeMs=Math.min(opts.endTimeMs,startTimeMs+count*1000/plan.fps)
    const part=scope.child()
    try{
      const result=await movieFileInScope(host,scene,{...opts,startTimeMs,endTimeMs,
        repairFrom:undefined,onDelivered:undefined,onFinishing:undefined},'sample',part,signal)
      samples.push(result)
      report?.(samples.length,windows.length)
    }finally{part.dispose()}
  }
  return estimateMovie(samples,plan.frameCount)
}
