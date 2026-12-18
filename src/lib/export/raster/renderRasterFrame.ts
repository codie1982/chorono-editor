import type { ParticleFrameBindings } from '@/lib/particles/simulation/ParticleFrameBindings'
import type {ChronoScene} from '../../types'
import type {VisualMediaSession} from '../../render/media/VisualMediaSession'
import {withMediaFrame} from '../../render/media/withMediaFrame'
import {canvasRenderer} from '../../render/CanvasRenderer'
import type {OverrideMap} from '../../evaluator'
import {acquireOutputCanvas} from '../resources/OutputCanvasAdapter'
import {encodeOutputCanvas} from '../resources/encodeOutputCanvas'
import type {OutputScope} from '../resources/OutputScope'
import {RASTER_MIME,RASTER_SUPPORTS_ALPHA,RASTER_EXTENSION} from './ImageEncoders'
import type {RasterExportOptions,RasterExportResult} from './RasterExportEngine'
import {assertRasterLayerSupport} from './assertRasterLayerSupport'
import {resolveRasterTarget} from './RasterTarget'

interface RasterFrameSource {
  surfaces?: import('../../render/resources/CanvasSurfacePool').CanvasSurfaceProvider
  /** Borrow already-prepared typed particle frames; the caller retains their resource pin through encoding settlement. */
  particleFrames?: ParticleFrameBindings
  /** Exact delivery dimensions for preview adapters. */
  target?: { width: number; height: number }
  /** Borrow an already evaluated live frame rather than sampling it again. */
  overrides?: OverrideMap
  /** Live previews can show the editor backdrop even when excluded from output. */
  output?: boolean
  maxEncodedBytes?: number
}

/** Internal frame step shared by single-image and sequence jobs. It never
 * submits another outer job. Caller owns scope through use of the returned Blob;
 * native surfaces and encoder workspace are released after actual encoding.
 * Viewport LOD/visible-area options are deliberately never forwarded. Every
 * image and sequence frame draws original layers over the full composition;
 * a previously warmed global viewport proxy cannot change output detail.
 */
export async function renderRasterFrame(scene:ChronoScene,opts:RasterExportOptions,scope:OutputScope,
  signal?:AbortSignal,media?:VisualMediaSession,source:RasterFrameSource={}):Promise<RasterExportResult>{
  return withRasterSurface(scene,opts,scope,signal,media,source,async(canvas,warnings)=>{
    const encoded=await encodeOutputCanvas(scope,canvas,opts.format,opts.quality??0.92,signal,source.maxEncodedBytes)
    scope.check(signal)
    return {blob:encoded.value,width:canvas.width,height:canvas.height,
      filename:`${scene.composition.id||'scene'}.${RASTER_EXTENSION[opts.format]}`,warnings}
  })
}

/** Borrow the full composed surface until consumption settles. Raw and image
 * delivery share evaluation, background, resolution and downsampling. */
export async function withRasterSurface<T>(scene:ChronoScene,opts:RasterExportOptions,scope:OutputScope,
  signal:AbortSignal|undefined,media:VisualMediaSession|undefined,source:RasterFrameSource,
  consume:(canvas:HTMLCanvasElement,warnings:string[])=>Promise<T>):Promise<T>{
  scope.check(signal)
  assertRasterLayerSupport(scene)
  const baseW=scene.composition.width,baseH=scene.composition.height
  const requested=opts.scale??1,timeMs=opts.timeMs??0,quality=opts.quality??0.92
  if(!Number.isFinite(requested)||!Number.isFinite(timeMs)||!Number.isFinite(quality)||quality<0||quality>1)throw new RangeError('Invalid raster time/scale/quality.')
  if(!Object.hasOwn(RASTER_MIME,opts.format))throw new TypeError('Unsupported raster format.')
  const scale=Math.max(1,requested)
  const target=resolveRasterTarget(scene.composition,source.target??{width:Math.round(baseW*scale),height:Math.round(baseH*scale)},opts.profile)
  const {width:outW,height:outH}=target.output,output=source.output??true
  const warnings:string[]=[]
  let background=opts.background??'scene'
  if(output&&background==='scene'&&scene.composition.backgroundInExport===false)background='transparent'
  if(background==='transparent'&&!RASTER_SUPPORTS_ALPHA[opts.format]){
    background={color:'#ffffff'};warnings.push(`${opts.format.toUpperCase()} has no alpha channel — transparent background exported as white.`)
  }
  const surface = (width:number,height:number) => source.surfaces?.acquire(width,height) ?? acquireOutputCanvas(scope,width,height)
  const base=surface(target.working.width,target.working.height)
  let resized:ReturnType<typeof acquireOutputCanvas>|undefined
  try{
    if(target.backing)base.context.scale(target.backing.scaleX,target.backing.scaleY)
    return await withMediaFrame(scene,timeMs,base.context,{signal,particleFrames:source.particleFrames,overrides:source.overrides,paramValues:opts.paramValues,includeBackground:background==='scene'},async(assets,overrides)=>{
      scope.check(signal)
      assertRasterLayerSupport(scene,undefined,overrides,timeMs)
      canvasRenderer.render(base.context,scene,timeMs,null,assets,{overrides,renderMode:'preview',output,background,paramValues:opts.paramValues,backing:target.backing})
      scope.check(signal)
      let canvas=base.canvas
      if(target.resize){
        resized=surface(outW,outH)
        if(output){resized.context.imageSmoothingEnabled=true;resized.context.imageSmoothingQuality='high'}
        resized.context.drawImage(base.canvas,0,0,outW,outH);canvas=resized.canvas
      }
      return consume(canvas,warnings)
    },media)
  }finally{resized?.release();base.release()}
}
