import type { ChronoScene, Keyframe, Layer, Track } from '../../types'
import { usesSignalSystem } from '../../export/runtimeExport'
import { compositionFill, compositionForOutput } from '../../paint/paintSource'
import { LayerIndex } from '../../scene/LayerIndex'
import { lottieStatic, writeLottieKeys, type LottieRecord } from './LottieProperties'
import { writeLottieShape } from './LottieShapes'
import { resolveFitRect } from '../../render/media/resolveFitRect'

export interface LottieExportOptions { timelineId?:string; workArea?:boolean }
/** Package-assigned image reference and original raster dimensions in pixels. */
export interface LottieExportImage { refId:string; width:number; height:number }
const supportedTracks=new Set(['transform.x','transform.y','transform.scaleX','transform.scaleY','transform.rotationDeg','opacity'])

/** Write an editable Lottie shape animation. An imported source's dimensions
 * and FPS stay attached to its timeline. Geometry and positions are pixels;
 * milliseconds become source frames, preserving authored subframes. The work area
 * sets the file's in/out points while preserving any earlier interpolation.
 * Incompatible visible content raises an error with the affected layer. The
 * optional package resolver supplies image metadata; its caller owns asset IO
 * and writes matching assets into the returned JSON. */
export function exportEditableLottie(scene:ChronoScene,options:LottieExportOptions={},
  resolveImage?:(assetId:string)=>LottieExportImage):LottieRecord {
  const timeline=options.timelineId?scene.timelines.find(item=>item.id===options.timelineId):scene.timelines[0]
  if(options.timelineId&&!timeline)throw new Error('Select an existing timeline for Lottie export.')
  if(scene.stateMachines?.length&&!options.timelineId)throw new Error('Select an authored timeline to export from a state-machine scene.')
  if(timeline?.segments?.length||timeline?.events?.length)throw new Error('Bake timeline segments or events before Lottie export.')
  const source=timeline?.lottieSource, {width,height}=source??scene.composition, fps=source?.frameRate??scene.composition.frameRate
  const duration=timeline?.durationMs??scene.composition.durationMs
  const start=options.workArea?timeline?.workAreaInMs??0:0,end=options.workArea?timeline?.workAreaOutMs??duration:duration
  if(![width,height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=16384)
    ||![fps,start,end].every(Number.isFinite)||fps<1||fps>240||start<0||end<=start||end>duration)
    throw new Error('Invalid Lottie canvas size, frame rate or export range.')
  if(scene.layers.length>4096)throw new Error('Lottie export supports at most 4,096 scene layers.')
  const frame=(timeMs:number)=>sourceFrame(timeMs,fps), first=frame(start),last=frame(end)
  const index=new LayerIndex(scene.layers), root=source?index.get(source.rootLayerId):undefined
  if(source&&!root)throw new Error('The imported Lottie timeline is missing its source group.')
  const tracks=new Map<string,Track>()
  for(const track of timeline?.tracks??[]){
    if(tracks.has(track.target))throw new Error(`Duplicate Lottie track target ${track.target}.`)
    tracks.set(track.target,track)
  }
  const active=new Set<string>(),included=new Set<string>(),order:{layer:Layer;parents:Layer[];start:number;end:number}[]=[]
  /** Walk painter order. A clip's parent range/visibility is inherited in
   * Chorono; merge it into the child export range before writing one flat layer. */
  const walk=(layer:Layer,parents:Layer[],inMs:number,outMs:number)=>{
    if(active.has(layer.id)||parents.length>64)throw new Error('Cyclic or oversized Lottie export hierarchy.')
    if(layer.hidden||layer.pathRole==='motion')return
    const clipIn=Math.max(inMs,layer.startMs??start),clipOut=Math.min(outMs,layer.endMs??end)
    if(clipOut<=clipIn)return
    active.add(layer.id);included.add(layer.id)
    order.push({layer,parents,start:clipIn,end:clipOut})
    for(const child of index.childrenOf(layer.id))walk(child,[...parents,layer],clipIn,clipOut)
    active.delete(layer.id)
  }
  for(const layer of root?[root]:index.roots)walk(layer,[],start,end)
  if(!source&&scene.layers.some(layer=>layer.parentId&&!index.get(layer.parentId)))throw new Error('Lottie export found a missing parent layer.')
  tracks.forEach((track,target)=>{
    if(!track.keyframes.length&&!usesSignalSystem(track))return
    const match=/^layers\.([^.]+)\.(.+)$/.exec(target)
    if(match&&included.has(match[1])&&(!supportedTracks.has(match[2])||usesSignalSystem(track)))
      throw new Error(`Lottie export requires baking or conversion for ${target}.`)
  })
  const ids=new Map(order.map(({layer},position)=>[layer.id,position+1]))
  const layers:LottieRecord[]=[]
  let nextImageIndex=ids.size+1
  for(const {layer,parents,start,end} of order){
    try{
      assertLottieLayer(layer)
      const key=(item:Layer,field:string)=>sortedKeys(tracks.get(`layers.${item.id}.${field}`))
      const scalar=(field:string,fallback:number,convert:(value:number)=>number,item=layer)=>{
        const keys=key(item,field)
        return keys.length?writeLottieKeys([keys],frame,convert):lottieStatic(convert(fallback))
      }
      const {anchorX,anchorY,x,y,scaleX,scaleY,rotationDeg}=layer.transform
      const isImage=layer.type==='image'
      const sx=key(layer,'transform.scaleX'),sy=key(layer,'transform.scaleY')
      const scale=sx.length||sy.length?writeLottieKeys([
        sx.length?sx:constantAlong(sy,scaleX),sy.length?sy:constantAlong(sx,scaleY),
      ],frame,value=>value*100):lottieStatic([scaleX*100,scaleY*100,100])
      const opacityOwners=[...parents,layer]
      const varying=opacityOwners.filter(item=>key(item,'opacity').length>0)
      if(layer.type!=='group'&&varying.length>1)throw new Error('Overlapping animated group opacity requires baking.')
      const owner=varying[0]??layer
      const alpha=opacityOwners.filter(item=>item!==owner).reduce((value,item)=>value*item.opacity,1)
      const ks={a:lottieStatic([anchorX,anchorY,0]),
        p:{s:true,x:scalar('transform.x',x,value=>value+anchorX),y:scalar('transform.y',y,value=>value+anchorY)},
        s:scale,r:scalar('transform.rotationDeg',rotationDeg,value=>value),
        o:layer.type==='group'?lottieStatic(100):scalar('opacity',owner.opacity,value=>value*alpha*100,owner)}
      const parent=parents.at(-1)
      const record={ddd:0,ind:ids.get(layer.id)!,ty:layer.type==='group'||isImage?3:4,nm:layer.name,sr:1,st:0,bm:0,
        ip:frame(start),op:frame(end),ks,...(parent?{parent:ids.get(parent.id)}:{}),
        ...(layer.type==='group'||isImage?{}:{shapes:writeLottieShape(layer)})}
      if(isImage){
        if(!resolveImage||!layer.image)throw new Error('Linked images require dotLottie or After Effects package export.')
        const image=resolveImage(layer.image.assetId)
        layers.push({...record,ks:{...ks,o:lottieStatic(100)}})
        layers.push(writeImageLeaf(layer,image,record.ind,nextImageIndex++,record.ip,record.op,ks.o))
      }else layers.push(record)
    }catch(error){throw new Error(`${layer.name}: ${error instanceof Error?error.message:String(error)}`)}
  }
  layers.reverse()
  if(!source){
    const background=compositionFill(compositionForOutput(scene.composition))
    if(background.type!=='none'){
      if(background.type!=='solid')throw new Error('Lottie supports a solid composition background. Convert the background or clear Export background.')
      layers.push({ddd:0,ind:layers.length+1,ty:4,nm:'Background',sr:1,st:0,ip:first,op:last,
        ks:{a:lottieStatic([0,0,0]),p:lottieStatic([0,0,0]),s:lottieStatic([100,100,100]),r:lottieStatic(0),o:lottieStatic(100)},
        shapes:writeLottieShape({id:'background',name:'Background',type:'shape',shape:'rect',size:{width,height},
          opacity:1,transform:{x:0,y:0,rotationDeg:0,scaleX:1,scaleY:1,anchorX:0,anchorY:0},style:{fill:background}})})
    }
  }
  return {v:'5.12.2',fr:fps,ip:first,op:last,w:width,h:height,nm:root?.name??scene.composition.id,ddd:0,assets:[],layers}
}

/** Snap only floating-point noise around integer frames. Without this, a
 * frame→ms→frame round trip can move a hold boundary past its original frame. */
function sourceFrame(timeMs:number,fps:number):number {
  const frame=timeMs*fps/1000,whole=Math.round(frame)
  return Math.abs(frame-whole)<=4*Number.EPSILON*Math.max(1,Math.abs(frame))?whole:frame
}

/** Preserve the animated transform/pivot on the parent. The leaf adds static
 * pixel fit within the image layer's local box and owns artwork opacity.
 * Cropping a cover fit requires a mask and is explicitly refused. */
function writeImageLeaf(layer:Layer,image:LottieExportImage,parent:number,ind:number,ip:number,op:number,opacity:unknown):LottieRecord {
  const fit=layer.image?.objectFit??'contain'
  if(!layer.size)throw new Error('Image bounds are unavailable.')
  const rect=resolveFitRect(fit,layer.size.width,layer.size.height,image.width,image.height,fit==='none'?0:0.5,fit==='none'?0:0.5)
  if(!rect)throw new Error('Image bounds are unavailable.')
  const {dx,dy,dw,dh}=rect
  if(fit==='cover'&&(dx < -1e-7||dy < -1e-7))throw new Error('Cropped image cover fit requires baking before export.')
  return {ddd:0,ind,ty:2,nm:layer.name,sr:1,st:0,bm:0,ip,op,parent,refId:image.refId,
    ks:{a:lottieStatic([0,0,0]),p:lottieStatic([dx,dy,0]),s:lottieStatic([dw/image.width*100,dh/image.height*100,100]),
      r:lottieStatic(0),o:opacity}}
}

/** Reject runtime-only or canvas-specific layer behavior before serialization. */
function assertLottieLayer(layer:Layer):void {
  if(layer.masks?.length||layer.effectsChain?.some(effect=>effect.enabled)||Object.keys(layer.effects??{}).length
    ||layer.motionBlur?.enabled||layer.blendMode&&layer.blendMode!=='source-over'||layer.instanceOf||layer.motionPath||layer.followPath
    ||layer.modifierStack||layer.booleanOperation||Object.keys(layer.paramBindings??{}).length
    ||Object.keys(layer.propertyExpressions?.fields??{}).length)
    throw new Error('Mask, effect, modifier or driven layer requires baking before Lottie export.')
}

/** Preserve authored values and outgoing easing. Lottie shape tracks require
 * strictly ascending times, so tied channels are surfaced as a conversion gap. */
function sortedKeys(track:Track|undefined):Keyframe[] {
  const keys=[...track?.keyframes??[]].sort((a,b)=>a.timeMs-b.timeMs)
  if(keys.some((key,index)=>!Number.isFinite(key.timeMs)||index>0&&key.timeMs<=keys[index-1].timeMs))throw new Error('Invalid or tied Lottie keyframe times.')
  return keys
}

/** Pair a constant scale axis with the other axis' exact sample clock. */
function constantAlong(clock:readonly Keyframe[],value:number):Keyframe[] {
  return clock.map(key=>({...key,value}))
}
