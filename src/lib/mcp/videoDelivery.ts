import { movieFileInScope, sampleMovie, type MovieOptions } from '../export/render/DesktopMovieFile'
import { desktopFrameStream, desktopMovieFile } from '../../components/desktop/desktopRender'
import type { JsonObject } from './protocol'
import type { ChronoScene } from '../types'
import { outputBlobBase64,type OutputScope } from '../export/resources'
import { wavByteLength } from '../audio/wav'
import { videoMixStatus } from '../export/render/videoMix'
import { LIMITS } from './protocol'
import { checkedVideoProfile, integratedVideoLimit, renderVideoInScope } from '../export/render/IntegratedVideoOutput'
import type { ChoronoRenderStatus } from '../export/choronoRender/ChoronoRenderBridge'
import type { SequenceExportResult } from '../export/sequence/SequenceExportEngine'
import { resolveSequenceFramePlan, sequenceFrameTimeMs } from '../export/sequence/SequenceFramePlan'
import { movieBudget, MOVIE_FRAMES, MOVIE_SECONDS } from '../../../packages/desktop/render/moviePlan.cjs'
import { videoProfile } from '../../../packages/desktop/render/videoProfiles.cjs'

export const maxDelivery=24*1024**2

/** Validate the delivery as a whole before rendering or mixing. Legacy calls
 * retain the original profile and unchanged automatic fallback behavior. */
export function inspectDelivery(args:JsonObject,retained=false) {
  const {container,codec,quality,bitrateKbps,includeAudio,sampleRate,startTimeMs,endTimeMs}=args
  if (args.intent !== 'video' && (args.previewOnly || args.maxRawBytes !== undefined))
    throw new Error('Sequence planning requires video intent.')
  if(args.encodingMethod!==undefined&&(!['saved','direct'].includes(args.encodingMethod)||retained||
    !['mp4','mov','webm'].includes(container)||args.intent!=='video'||args.backend==='builtin'))
    throw Error('File delivery requires a Desktop 2D video and explicit movie container.')
  if(args.measurePerformance&&(!args.previewOnly||!args.encodingMethod))throw Error('Use previewOnly with a file encoding method to measure performance.')
  if(args.repairFromFrame!==undefined&&args.encodingMethod!=='saved')throw Error('Repair requires saved frames.')
  const zip=container==='png-sequence'
  const configured=[codec,quality,bitrateKbps,includeAudio,sampleRate].some(v=>v!==undefined)
  if(!retained&&[args.renderJobIds,args.renderClipId,args.renderSource,args.expectedOutputRevision].some(v=>v!==undefined))
    throw new Error('Choose authorized renderJobIds and a render source.')
  if(args.intent!=='video' && (retained||configured||container||startTimeMs!==undefined||endTimeMs!==undefined))
    throw new Error('Choose video intent for video or image sequence delivery.')
  if((zip||args.backend==='builtin')&&(configured||container&&!zip)||zip&&args.backend==='chorono')
    throw new Error('PNG sequence does not accept video settings.')
  if(quality&&bitrateKbps!==undefined)throw new Error('Choose quality or bitrateKbps.')
  if(sampleRate&&!includeAudio)throw new Error('Enable includeAudio to select a sample rate.')
  if(retained&&(!args.expectedOutputRevision||!args.renderSource||!!args.renderClipId!==(args.renderSource==='layer')||
    includeAudio||args.timelineIds||args.fps!==undefined||args.scale!==undefined||args.background||args.profile))
    throw new Error('Use the retained source settings, expectedOutputRevision and a clip ID only for layer delivery.')
  const format=container??'mp4'
  if(zip||args.backend==='builtin'||!configured&&!container&&!retained)return undefined
  videoProfile(format,{codec,quality,bitrateKbps})
  return {format,codec,quality,bitrateKbps,sampleRate:includeAudio?sampleRate??48000:undefined}
}

/** Validate a half-open interval in milliseconds before consuming any frame. */
export function deliveryRange(args:JsonObject,duration:number,fps:number,explicit:boolean,maxFrames=300) {
  const startTimeMs=args.startTimeMs??0,endTimeMs=args.endTimeMs??duration
  if(startTimeMs<0||endTimeMs>duration+1e-7)throw new Error('Choose a range inside the source duration.')
  const range=explicit||args.startTimeMs!==undefined||args.endTimeMs!==undefined?{startTimeMs,endTimeMs}:{}
  return {...resolveSequenceFramePlan(duration,fps,range,maxFrames),range}
}

/** Plan only, before a canvas, encoder or audio context exists. The aggregate
 * byte count is the sum of RGBA8 samples plus an optional PCM WAV, not an
 * estimate of resident memory or compressed size. The file cap is enforced
 * separately as the encoded payload becomes available. */
export function planDelivery(args: JsonObject, duration: number, fps: number, width: number, height: number,
  options: { explicit?: boolean; transfer?: boolean; sampleRate?: 44100 | 48000 } = {}) {
  const { explicit, transfer, sampleRate } = options
  const file = args.encodingMethod !== undefined
  if (!Number.isSafeInteger(width * height) || width < 1 || height < 1 || (!file && width * height > LIMITS.previewPixels))
    throw new Error('Sequence exceeds the MCP pixel limit.')
  const plan = deliveryRange(args, duration, fps, !!explicit, file ? MOVIE_FRAMES : transfer ? 1800 : 300)
  const { range, frameCount, startTimeMs } = plan
  const endTimeMs = range.endTimeMs ?? duration
  const audioBytes = sampleRate && file ? 44+4*Math.ceil((endTimeMs-startTimeMs)*sampleRate/1000) : sampleRate ? wavByteLength({ sampleRate, numberOfChannels: 2,
    length: Math.ceil((endTimeMs - startTimeMs) * sampleRate / 1000) }) : 0
  const budget = movieBudget(width,height,frameCount,fps,audioBytes,args.bitrateKbps)
  const totalRawBytes = budget.rawImageBytes + audioBytes
  if (args.maxRawBytes !== undefined && totalRawBytes > args.maxRawBytes)
    throw new Error('Sequence requires ' + totalRawBytes + ' raw bytes, exceeding maxRawBytes.')
  if(file){
    const issue=integratedVideoLimit(width,height,fps,frameCount,true)
    if(issue||endTimeMs-startTimeMs>MOVIE_SECONDS*1000)throw Error(issue||`Use at most ${MOVIE_SECONDS} seconds.`)
    if(args.repairFromFrame>frameCount)throw Error('Repair frame outside selection.')
  }
  if (!file && audioBytes >= maxDelivery) throw new Error('Audio exceeds the delivery budget.')
  const summary = { width, height, fps: plan.fps, frameCount, startTimeMs, endTimeMs,
    lastTimeMs: sequenceFrameTimeMs(plan, frameCount - 1), ...budget, totalRawBytes,
    ...(file ? {encodingMethod:args.encodingMethod} : transfer ? {} : { maxFileBytes: maxDelivery }) }
  return { range, summary }
}

/** Check explicit video profiles before retained jobs open any frames. */
export function checkMoviePlan(status: ChoronoRenderStatus, delivery: ReturnType<typeof inspectDelivery>,
  summary: ReturnType<typeof planDelivery>['summary']) {
  if (!delivery) return
  checkedVideoProfile(status, delivery)
  const error = integratedVideoLimit(summary.width, summary.height, summary.fps, summary.frameCount, 'encodingMethod' in summary)
  if (error) throw new Error(error)
}

/** Complete a single output in the existing resource reservation. Return only
 * a bounded payload to the broker, which owns the user-visible file. */
export async function deliverVideo(scene:ChronoScene,args:JsonObject,status:ChoronoRenderStatus,scope:OutputScope,
  signal:AbortSignal|undefined,settings:{fps:number;width:number;height:number;duration:number;sequence?:SequenceExportResult}) {
  const {fps,width,height,duration,sequence}=settings
  const delivery=inspectDelivery(args,!!sequence)
  const {range,summary}=planDelivery(args,duration,fps,width,height,{explicit:!!delivery || !!sequence,sampleRate:delivery?.sampleRate})
  checkMoviePlan(status,delivery,summary)
  if (delivery?.sampleRate) {
    const { error } = videoMixStatus(scene, summary.startTimeMs, summary.endTimeMs, !!args.encodingMethod)
    if (error) throw new Error(error)
  }
  if(args.encodingMethod&&delivery) {
    const host=desktopMovieFile()
    if(!host)throw Error('Desktop file delivery unavailable.')
    const options:MovieOptions={startTimeMs:summary.startTimeMs,endTimeMs:summary.endTimeMs,fps,
      method:args.encodingMethod,repairFrom:args.repairFromFrame?args.repairFromFrame-1:undefined,
      delivery,scale:args.scale??1,background:args.background??'scene',profile:args.profile??'final-native',name:args.name}
    if(args.previewOnly)return {previewOnly:true,...summary,
      estimate:args.measurePerformance?await sampleMovie(host,scene,options,scope,signal):undefined}
    const result=await movieFileInScope(host,scene,options,'exports',scope,signal)
    return {...summary,...result,backend:'chorono',intent:'video',artifact:result.format,bytes:result.movieBytes}
  }
  if (args.previewOnly) return { previewOnly: true, ...summary }
  const output=await renderVideoInScope(scene,{...range,fps,scale:args.scale??1,background:args.background??'scene',
    profile:args.profile??'final-native',encoder:args.container==='png-sequence'||args.backend==='builtin'?undefined:status,
    title:args.name,delivery,frameStream:desktopFrameStream(),prepared:sequence?{width,height,sequence}:undefined},scope,signal,undefined,maxDelivery)
  const zip=output.artifact==='png-sequence'
  return {...summary,backend:zip?'builtin':'chorono',intent:'video',artifact:output.artifact,width,height,fps,
    frameCount:output.frameCount,extension:zip?'.zip':'.'+output.artifact,
    ...('codec' in output?{codec:output.codec,audio:output.audio}:{}),
    data:(await outputBlobBase64(scope,output.blob,maxDelivery,signal)).value,warnings:output.warnings}
}
