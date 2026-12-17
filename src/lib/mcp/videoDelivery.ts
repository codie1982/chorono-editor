import { desktopFrameStream } from '../../components/desktop/desktopRender'
import type { JsonObject } from './protocol'
import type { ChronoScene } from '../types'
import { outputBlobBase64,type OutputScope } from '../export/resources'
import { renderVideoInScope } from '../export/render/IntegratedVideoOutput'
import type { ChoronoRenderStatus } from '../export/choronoRender/ChoronoRenderBridge'
import type { SequenceExportResult } from '../export/sequence/SequenceExportEngine'
import { resolveSequenceFramePlan } from '../export/sequence/SequenceFramePlan'
import { videoProfile } from '../../../packages/desktop/render/videoProfiles.cjs'

export const maxDelivery=24*1024**2

/** Validate the delivery as a whole before rendering or mixing. Legacy calls
 * retain the original profile and unchanged automatic fallback behavior. */
export function inspectDelivery(args:JsonObject,retained=false) {
  const {container,codec,quality,bitrateKbps,includeAudio,sampleRate,startTimeMs,endTimeMs}=args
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
export function deliveryRange(args:JsonObject,duration:number,fps:number,explicit:boolean) {
  const startTimeMs=args.startTimeMs??0,endTimeMs=args.endTimeMs??duration
  if(startTimeMs<0||endTimeMs>duration+1e-7)throw new Error('Choose a range inside the source duration.')
  const range=explicit||args.startTimeMs!==undefined||args.endTimeMs!==undefined?{startTimeMs,endTimeMs}:{}
  return {...resolveSequenceFramePlan(duration,fps,range,300),range}
}

/** Complete a single output in the existing resource reservation. Return only
 * a bounded payload to the broker, which owns the user-visible file. */
export async function deliverVideo(scene:ChronoScene,args:JsonObject,status:ChoronoRenderStatus,scope:OutputScope,
  signal:AbortSignal|undefined,settings:{fps:number;width:number;height:number;duration:number;sequence?:SequenceExportResult}) {
  const {fps,width,height,duration,sequence}=settings
  const delivery=inspectDelivery(args,!!sequence)
  const {range}=deliveryRange(args,duration,fps,!!delivery)
  const output=await renderVideoInScope(scene,{...range,fps,scale:args.scale??1,background:args.background??'scene',
    profile:args.profile??'final-native',encoder:args.container==='png-sequence'||args.backend==='builtin'?undefined:status,
    title:args.name,delivery,frameStream:desktopFrameStream(),prepared:sequence?{width,height,sequence}:undefined},scope,signal,undefined,maxDelivery)
  const zip=output.artifact==='png-sequence'
  return {backend:zip?'builtin':'chorono',intent:'video',artifact:output.artifact,width,height,fps,
    frameCount:output.frameCount,extension:zip?'.zip':'.'+output.artifact,
    ...('codec' in output?{codec:output.codec,audio:output.audio}:{}),
    data:(await outputBlobBase64(scope,output.blob,maxDelivery,signal)).value,warnings:output.warnings}
}
