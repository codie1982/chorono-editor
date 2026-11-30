import { DEFAULT_TRANSFORM } from '../../defaults'
import { requireFrameBytes } from '../../asset/metadata/frameBytes'
import type { Layer, Timeline, Track, Transform } from '../../types'
import { lottieNumber, lottieRecord, readLottieChannel, staticLottieValue, type LottieRecord } from './LottieProperties'
import { readLottieGeometry, readLottiePaint } from './LottieShapes'

interface EditableLottie {
  layers:Layer[]
  timeline:Timeline
  warnings:string[]
}

/** Native asset identity and logical artwork bounds in composition pixels. */
export interface LottieImportImage {
  readonly assetId: string
  readonly width: number
  readonly height: number
}

/** Convert one 2D Lottie composition to editable layers and one timeline. The
 * composition's in-point becomes zero ms. Input shape stacking is reversed
 * for Canvas painter order. Only the original sandboxed JSON data is inspected;
 * fonts, media URLs and executable expressions are never resolved here.
 * Package callers may supply already resolved images keyed by Lottie refId. */
export function importEditableLottie(document:unknown,id:()=>string,name:string,
  images?:ReadonlyMap<string,LottieImportImage>):EditableLottie {
  const source=lottieRecord(document)
  const width=lottieNumber(source.w),height=lottieNumber(source.h),fps=lottieNumber(source.fr)
  const first=lottieNumber(source.ip??0),last=lottieNumber(source.op)
  requireFrameBytes(width,height)
  if(fps<1||fps>240||last<=first||last-first>fps*3600)throw new Error('Invalid Lottie composition time range or frame rate.')
  if(!Array.isArray(source.layers)||source.layers.length>1024)throw new Error('Invalid Lottie layer list or import limit exceeded.')
  const time=(frame:number)=>(frame-first)*1000/fps
  const durationMs=time(last),root=group(id(),name),layers:Layer[]=[root],tracks:Track[]=[],warnings:string[]=[]
  const messages=new Set<string>()
  const report=(label:string,error:unknown)=>{
    const message=`${label}: ${error instanceof Error?error.message:String(error)}`
    if(messages.has(message))return
    messages.add(message)
    if(warnings.length<100)warnings.push(message)
    else if(warnings.length===100)warnings.push('Additional Lottie conversion warnings were omitted.')
  }
  const entries=[...source.layers].reverse().map(item=>({ source:lottieRecord(item),id:id() }))
  const index=new Map<number,typeof entries[number]>()
  for(const entry of entries){
    if(entry.source.ind===undefined)continue
    const n=lottieNumber(entry.source.ind)
    if(index.has(n))throw new Error('Lottie layer indices must be unique.')
    index.set(n,entry)
  }
  const visualOrder:string[]=[],actualOrder:string[]=[]
  let shapeCount=0,keyCount=0
  const append=(layer:Layer,property:string,source:unknown,axis:number,base:number,convert:(n:number)=>number)=>{
    const {value,keys}=readLottieChannel(source,axis,base,convert,time,id)
    if(keys.length){
      keyCount+=keys.length
      if(keyCount>64_000)throw new RangeError('Lottie keyframe count exceeds the import limit.')
      if(tracks.length>=8192)throw new RangeError('Lottie track count exceeds the import limit.')
      tracks.push({target:`layers.${layer.id}.${property}`,keyframes:keys})
    }
    return value
  }
  /** A transform container always remains active for independently visible AE
   * children. Artwork retains its own visibility and opacity on a child group. */
  const transform=(layer:Layer,value:unknown,opacity?:Layer)=>{
    if(value===undefined)return
    const t=lottieRecord(value)
    if(t.sk!==undefined&&lottieNumber(staticLottieValue(t.sk))!==0)throw new Error('Skew is unsupported.')
    const a=t.a===undefined?[0,0]:staticLottieValue(t.a)
    if(!Array.isArray(a))throw new Error('Invalid static anchor.')
    const ax=lottieNumber(a[0]),ay=lottieNumber(a[1]),p=t.p===undefined?undefined:lottieRecord(t.p)
    const result:Transform={...DEFAULT_TRANSFORM,anchorX:ax,anchorY:ay}
    result.x=append(layer,'transform.x',p?.s?p.x:p,0,-ax,v=>v-ax)
    result.y=append(layer,'transform.y',p?.s?p.y:p,p?.s?0:1,-ay,v=>v-ay)
    result.scaleX=append(layer,'transform.scaleX',t.s,0,1,v=>v/100)
    result.scaleY=append(layer,'transform.scaleY',t.s,1,1,v=>v/100)
    result.rotationDeg=append(layer,'transform.rotationDeg',t.r??t.rz,0,0,v=>v)
    layer.transform=result
    if(opacity)opacity.opacity=append(opacity,'opacity',t.o,0,1,v=>v/100)
  }
  const shapes=(items:unknown,parent:Layer,depth:number)=>{
    if(depth>32||!Array.isArray(items)||items.length>4096)throw new RangeError('Invalid or oversized Lottie shape group.')
    const visible=items.map(lottieRecord).filter(item=>!item.hd)
    shapeCount+=visible.length
    if(shapeCount>8192)throw new RangeError('Lottie shape count exceeds the import limit.')
    const fill=visible.find(item=>item.ty==='fl'),stroke=visible.find(item=>item.ty==='st')
    const paths=visible.filter(item=>['sh','rc','el'].includes(String(item.ty)))
    if(paths.length>1&&fill)report(parent.name,'Compound fill is imported as separate editable shapes.')
    if(visible.filter(item=>item.ty==='fl'||item.ty==='st').length>Number(!!fill)+Number(!!stroke))
      report(parent.name,'Only the first solid fill and stroke are preserved.')
    for(const item of [...visible].reverse()){
      const label=displayName(item.nm,parent.name)
      try{
        if(item.ty==='gr'){
          const wrapper=group(id(),label,parent.id),start=tracks.length
          try{
            const t=Array.isArray(item.it)?item.it.map(lottieRecord).find(child=>child.ty==='tr'):undefined
            transform(wrapper,t,wrapper)
          }catch(error){tracks.length=start;throw error}
          layers.push(wrapper)
          shapes(item.it,wrapper,depth+1)
        }else if(paths.includes(item)){
          const {x,y,radius,...geometry}=readLottieGeometry(item)
          const style=readLottiePaint(fill,stroke)
          layers.push({...group(id(),label,parent.id),...geometry,style:{...style,cornerRadius:radius},
            transform:{...DEFAULT_TRANSFORM,x,y}})
        }else if(!['fl','st','tr'].includes(String(item.ty)))report(label,`Shape operator ${String(item.ty)} is unsupported.`)
      }catch(error){if(error instanceof RangeError)throw error;report(label,error)}
    }
  }
  for(const entry of entries){
    const item=entry.source,label=displayName(item.nm,'Lottie layer')
    const parent=item.parent===undefined?undefined:index.get(lottieNumber(item.parent))
    if(item.parent!==undefined&&!parent)throw new Error(`Missing Lottie parent for ${label}.`)
    let cursor=parent
    const ancestors=new Set([entry])
    while(cursor){
      if(ancestors.has(cursor)||ancestors.size>64)throw new Error('Cyclic or oversized Lottie layer hierarchy.')
      ancestors.add(cursor)
      cursor=index.get(Number(cursor.source.parent))
    }
    const wrapper=group(entry.id,label,parent?.id??root.id)
    const artwork=group(id(),label,wrapper.id)
    const image=item.ty===2&&typeof item.refId==='string'?images?.get(item.refId):undefined
    const start=tracks.length
    try{
      if(item.ddd||item.ao)throw new Error('3D transforms and auto-orientation require conversion before import.')
      const inTime=time(lottieNumber(item.ip??first)),outTime=time(lottieNumber(item.op??last))
      if(outTime<=inTime)throw new Error('Invalid layer visibility range.')
      artwork.startMs=Math.max(0,inTime)
      artwork.endMs=outTime-1e-7
      artwork.hidden=item.hd===true
      if(item.tm||item.sr!==undefined&&item.sr!==1)report(label,'Layer time remap or stretch is omitted.')
      transform(wrapper,item.ks,item.ty===4||image?artwork:undefined)
    }catch(error){
      tracks.length=start
      if(error instanceof RangeError)throw error
      report(label,error)
      artwork.hidden=true
    }
    layers.push(wrapper)
    if(item.tt||item.hasMask||Array.isArray(item.masksProperties)&&item.masksProperties.length||Array.isArray(item.ef)&&item.ef.length||Number(item.bm)>0)
      report(label,'Mask, matte, blend mode or effect is omitted from the editable conversion.')
    if(image&&(!artwork.hidden||item.hd===true)){
      layers.push({...artwork,type:'image',size:{width:image.width,height:image.height},
        image:{assetId:image.assetId,objectFit:'fill'}})
      visualOrder.push(artwork.id)
    }else if(item.ty===4&&(!artwork.hidden||item.hd===true)){
      layers.push(artwork);visualOrder.push(artwork.id)
      shapes(item.shapes,artwork,0)
    }else if(item.ty!==3&&item.ty!==4&&!image) report(label,item.ty===2?'Image source is unavailable in the editable conversion.':`Layer type ${String(item.ty)} is unsupported.`)
  }
  const children=new Map<string,Layer[]>(),paintIds=new Set(visualOrder)
  for(const layer of layers){
    if(!layer.parentId)continue
    const siblings=children.get(layer.parentId)
    if(siblings)siblings.push(layer)
    else children.set(layer.parentId,[layer])
  }
  const walk=(layer:Layer)=>{
    if(paintIds.has(layer.id))actualOrder.push(layer.id)
    for(const child of children.get(layer.id)??[])walk(child)
  }
  walk(root)
  if(visualOrder.some((item,index)=>actualOrder[index]!==item))report(name,'Interleaved parenting changes the paint order in Chorono.')
  const timelineName=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,52)||'lottie'
  const timeline:Timeline={id:`${timelineName}-${id().slice(-10)}`,durationMs,loop:false,autoplay:true,tracks,layerIds:layers.map(layer=>layer.id),
    lottieSource:{width,height,frameRate:fps,rootLayerId:root.id}}
  return {layers,timeline,warnings}
}

/** Identity-transform container. The document drop shifts the single root and
 * all animated channels therefore remain valid in their original local space. */
function group(id:string,name:string,parentId?:string):Layer {
  return {id,name,type:'group',parentId,transform:{...DEFAULT_TRANSFORM,x:0,y:0},size:{width:0,height:0},opacity:1}
}

/** Keep source display names within editor panel limits. */
function displayName(value:unknown,fallback:string):string {
  return typeof value==='string'&&value.trim()?value.trim().slice(0,128):fallback
}
