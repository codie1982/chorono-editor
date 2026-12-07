import { editorResourceBudget, type ResourceReservation } from '../../../resources/budget'
import { BoundedJobQueue, OneShotWorkerClient } from '../../../resources/jobs'
import type { CanvasSurfaceProvider } from '../../../render/resources/CanvasSurfacePool'
import { imageDocumentSources } from '../sourceReferences'
import type { LayeredImageDocument } from '../types'
import { IMAGE_FLOAT_WORKING_BYTES, FloatImageEvaluator, type FloatImageStage } from './floatEvaluator'
import { FloatImageMemory } from './floatMemory'
import type { ImageRasterSource } from './floatRaster'
import type { FloatImageReply, FloatImageRequest } from './imageFloat.worker'
import type { ImageCoverage } from './coverage'

const worker=new OneShotWorkerClient<FloatImageRequest,FloatImageReply>({
  label:'Texture CPU',timeoutMs:120000,
  createWorker:()=>new Worker(new URL('./imageFloat.worker.ts', import.meta.url))
})
const queue=new BoundedJobQueue({concurrency:1,maxQueued:16})

/** Find intrinsic decode dimensions without applying DOM layout or a zoom. */
function imageSize(image:CanvasImageSource):{width:number;height:number} {
  if('naturalWidth' in image)return {width:image.naturalWidth,height:image.naturalHeight}
  if('videoWidth' in image)return {width:image.videoWidth,height:image.videoHeight}
  if('displayWidth' in image)return {width:image.displayWidth,height:image.displayHeight}
  return {width:Number(image.width),height:Number(image.height)}
}

/** Admit one byte charge to the common editor budget before allocation. */
function reserve(bytes:number):ResourceReservation {
  const result=editorResourceBudget.reserve('scratch',bytes)
  if(!result)throw new RangeError('Texture image exceeds the available editor scratch budget.')
  return result
}

/** Read each referenced immutable bitmap through the standard display decode.
 * Callers borrow the returned raw pixels until synchronous/worker settlement. */
function prepareSources(document:LayeredImageDocument,images:ReadonlyMap<string,CanvasImageSource>,surfaces:CanvasSurfaceProvider,
  charge:number,signal?:AbortSignal){
  const sources=new Map<string,ImageRasterSource>(),tickets:ResourceReservation[]=[]
  let largest=0
  try{
    for(const reference of Array.from(imageDocumentSources(document))){
      signal?.throwIfAborted()
      const id=reference.assetId
      if(sources.has(id))continue
      const image=images.get(id)
      if(!image)throw new Error('Image source is not ready: '+id)
      const {width,height}=imageSize(image)
      if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>16777216)
        throw new RangeError('Texture source dimensions exceed the decode budget: '+id)
      const bytes=width*height*4,ticket=reserve(bytes*charge)
      tickets.push(ticket);largest=Math.max(largest,bytes)
      const surface=surfaces.acquire(width,height)
      try{
        surface.context.drawImage(image,0,0)
        sources.set(id,{width,height,data:surface.context.getImageData(0,0,width,height).data})
        ticket.commit()
      }finally{surface.release()}
    }
    return {sources,largest,release:()=>{sources.clear();for(const ticket of tickets)ticket.release()}}
  }catch(error){for(const ticket of tickets)ticket.release();throw error}
}

/** Present exact RGBA bytes through a staging surface. DrawImage preserves the
 * destination transform/clip; applying putImageData directly would bypass both. */
export function paintFloatImage(ctx:CanvasRenderingContext2D,pixels:Uint8ClampedArray,document:LayeredImageDocument,surfaces:CanvasSurfaceProvider,
  target:Pick<LayeredImageDocument,'width'|'height'>=document):void {
  const {width,height}=document
  const temporary=reserve(pixels.byteLength)
  try{
    const surface=surfaces.acquire(width,height)
    try{
      const data=surface.context.createImageData(width,height)
      data.data.set(pixels)
      surface.context.putImageData(data,0,0)
      ctx.drawImage(surface.canvas,0,0,target.width,target.height)
    }finally{surface.release()}
  }finally{temporary.release()}
}

/** Synchronous evaluation for layer-local sampling, the clipboard and existing
 * renderer API. Uses the same math and admission as the background job. */
export function drawFloatImage(ctx:CanvasRenderingContext2D,document:LayeredImageDocument,frame:string,
  images:ReadonlyMap<string,CanvasImageSource>,surfaces:CanvasSurfaceProvider,stage:FloatImageStage):void {
  const memory=new FloatImageMemory(IMAGE_FLOAT_WORKING_BYTES,editorResourceBudget)
  const input=prepareSources(document,images,surfaces,1)
  let ticket:ResourceReservation|undefined
  try{
    ticket=reserve(document.width*document.height*4+256*256*4)
    const pixels=new Uint8ClampedArray(document.width*document.height*4)
    new FloatImageEvaluator(document,frame,input.sources,memory).write(pixels,stage)
    paintFloatImage(ctx,pixels,document,surfaces)
  }finally{ticket?.release();memory.dispose();input.release()}
}

/** Run one exact CPU job off the UI thread. Admission includes bitmap clones,
 * both copies of the result, and a lease for the worker's scoped float buffers.
 * Consume installs or copies the result while its byte charge remains held. */
export function withFloatImage<T>(document:LayeredImageDocument,frame:string,images:ReadonlyMap<string,CanvasImageSource>,
  surfaces:CanvasSurfaceProvider,stage:FloatImageStage,consume:(pixels:Uint8ClampedArray)=>T,signal?:AbortSignal):Promise<T>{
  return queue.submit(async native=>{
    const input=prepareSources(document,images,surfaces,2,native)
    let ticket:ResourceReservation|undefined
    try{
      const bytes=document.width*document.height*4
      const workingBytes=Math.min(IMAGE_FLOAT_WORKING_BYTES,Math.max(8*1024**2,bytes*20+input.largest*4))
      ticket=reserve(2*bytes+workingBytes+256*256*4)
      const result=await worker.execute({kind:'frame',document,frame,stage,sources:input.sources,workingBytes},native)
      native.throwIfAborted()
      if(!(result instanceof Uint8ClampedArray))throw new Error('Texture worker returned an invalid frame.')
      return consume(result)
    }finally{ticket?.release();input.release()}
  },{signal})
}

/** Feather a transient full-resolution selection off the UI thread. The
 * request shares frame job admission and cancellation, and retains no pixels
 * beyond the result adopted by the current selection. */
export function featherFloatSelection(coverage:ImageCoverage,sigma:number,signal:AbortSignal):Promise<ImageCoverage>{
  if(!Number.isFinite(sigma)||sigma<0||sigma>100)return Promise.reject(new RangeError('Feather requires a sigma between 0 and 100 px.'))
  return queue.submit(async native=>{
    if(!sigma)return coverage
    const bytes=coverage.values.byteLength,workingBytes=2*bytes
    const ticket=reserve(workingBytes+3*bytes)
    try{
      const result=await worker.execute({kind:'feather',coverage,sigma,workingBytes},native)
      native.throwIfAborted()
      if(!(result instanceof Float32Array))throw new Error('Texture worker returned an invalid selection.')
      return {...coverage,values:result}
    }finally{ticket.release()}
  },{signal})
}
