import type { Matrix2D } from '../../../geometry/Matrix2D'
import { imageLayerMatrix } from '../coordinates'
import type { ImageDocumentLayer, LayeredImageDocument } from '../types'
import { compositeImagePixel, createDissolveSampler } from './blend'
import { clampUnit, floatToRgba8 } from './color'
import { applyImageEffect, imageEffectHalo, type ImageEffect } from './effects'
import { FloatImageMemory } from './floatMemory'
import { replayFloatCel, type ImageRasterSources } from './floatRaster'
import { gaussianBlur, readImageSample, type ImageBoundary } from './sampling'

interface PixelRegion { x:number; y:number; width:number; height:number }
export type FloatImageStage={kind:'composite'}|{kind:'layer';layerId:string}|{kind:'mask';layerId:string;raw:boolean}|{kind:'effectInput';layerId:string;effectId:string}|{kind:'cel';layerId:string}
export const IMAGE_EVALUATION_TILE=256
export const IMAGE_FLOAT_WORKING_BYTES=256*1024**2
const LOCAL_CACHE_BYTES=64*1024**2

/** The requested footprint includes every tap. Repeat across a true frame
 * boundary needs the full corresponding axis, so no artificial tile wraps. */
function expand(region:PixelRegion,x:number,y:number,doc:LayeredImageDocument,boundary:ImageBoundary):PixelRegion {
  const left=region.x-x,top=region.y-y,right=region.x+region.width+x,bottom=region.y+region.height+y
  const wrapX=boundary==='repeat'&&(left<0||right>doc.width),wrapY=boundary==='repeat'&&(top<0||bottom>doc.height)
  const startX=wrapX?0:Math.max(0,left),startY=wrapY?0:Math.max(0,top)
  return {x:startX,y:startY,width:(wrapX?doc.width:Math.min(doc.width,right))-startX,
    height:(wrapY?doc.height:Math.min(doc.height,bottom))-startY}
}

/** Copy a region from an interleaved requested footprint, retaining identity
 * when the footprint is already exact. Both buffers belong to the job. */
function crop(data:Float32Array,source:PixelRegion,region:PixelRegion,channels:number,memory:FloatImageMemory):Float32Array {
  if(source.width===region.width&&source.height===region.height)return data
  const next=memory.allocate(region.width*region.height*channels)
  for(let row=0;row<region.height;row++){
    const start=((row+region.y-source.y)*source.width+region.x-source.x)*channels
    next.set(data.subarray(start,start+region.width*channels),row*region.width*channels)
  }
  memory.release(data)
  return next
}

/** Sample a linear local plane at absolute document pixel centers. RGBA has
 * transparent exterior. An unseeded mask has an opaque exterior. */
function project(data:Float32Array,doc:LayeredImageDocument,region:PixelRegion,matrix:Matrix2D,channels:1|4,
  memory:FloatImageMemory,exterior=0):Float32Array {
  const inverse=matrix.invert(),result=memory.allocate(region.width*region.height*channels)
  const {width,height}=doc
  for(let row=0;row<region.height;row++){
    memory.check?.()
    for(let col=0;col<region.width;col++){
      const px=region.x+col+.5,py=region.y+row+.5
      const x=inverse.a*px+inverse.c*py+inverse.e-.5,y=inverse.b*px+inverse.d*py+inverse.f-.5
      const target=(row*region.width+col)*channels
      for(let c=0;c<channels;c++)result[target+c]=readImageSample(data,width,height,channels,x,y,c,'transparent')
      if(exterior)result[target]+=1-clampUnit(Math.min(x+1,width-x))*clampUnit(Math.min(y+1,height-y))
    }
  }
  return result
}

/** Evaluate one immutable v5 frame into caller-owned straight SDR bytes.
 * Source cels remain local, effect neighborhoods are resolved in document
 * space, and each output tile completes its own isolated group stack. */
export class FloatImageEvaluator {
  private readonly children=new Map<string,ImageDocumentLayer[]>()
  private readonly cache=new Map<string,Float32Array>()
  private readonly samples={count:0}
  private readonly countedCels=new Set<string>()
  private cachedBytes=0

  constructor(private readonly doc:LayeredImageDocument,private readonly frame:string,
    private readonly sources:ImageRasterSources,private readonly memory:FloatImageMemory){
    if(!doc.frames.includes(frame))throw new Error('Image frame is missing.')
    for(const layer of doc.layers){
      const id=layer.parentId??'',siblings=this.children.get(id)
      if(siblings)siblings.push(layer)
      else this.children.set(id,[layer])
    }
  }

  /** Paint all requested tiles into their explicit frame byte offsets. The
   * caller owns the final RGBA array, which only quantizes at this boundary. */
  write(out:Uint8ClampedArray,stage:FloatImageStage):void {
    const {width,height}=this.doc
    if(out.length!==width*height*4)throw new RangeError('Invalid texture result size.')
    const layer=stage.kind==='composite'?undefined:this.doc.layers.find(l=>l.id===stage.layerId)
    if(stage.kind!=='composite'&&!layer)throw new Error('Image layer is missing.')
    if(stage.kind==='cel'){
      floatToRgba8(this.local(layer!),out)
      return
    }
    const levels=stage.kind==='effectInput'?layer!.effects?.findIndex(effect=>effect.id===stage.effectId):undefined
    if(stage.kind==='effectInput'&&(levels===undefined||levels<0))throw new Error('Image effect is missing.')
    for(let y=0;y<height;y+=IMAGE_EVALUATION_TILE)for(let x=0;x<width;x+=IMAGE_EVALUATION_TILE){
      this.memory.check?.()
      const region={x,y,width:Math.min(IMAGE_EVALUATION_TILE,width-x),height:Math.min(IMAGE_EVALUATION_TILE,height-y)}
      const tile=stage.kind==='composite'?this.stack('',region):stage.kind==='layer'?this.stack(layer!.parentId??'',region,layer!.id):stage.kind==='mask'
        ?this.mask(layer!,region,stage.raw):this.effectLayer(layer!,region,layer!.effects!.slice(0,levels))
      try{
        const count=region.width*region.height
        if(stage.kind==='mask'){
          for(let row=0;row<region.height;row++)for(let col=0;col<region.width;col++){
            const i=((y+row)*width+x+col)*4,a=Math.round(clampUnit(tile[row*region.width+col])*255)
            out[i]=out[i+1]=out[i+2]=a?255:0;out[i+3]=a
          }
        }else{
          const pixels=floatToRgba8(tile,new Uint8ClampedArray(count*4))
          for(let row=0;row<region.height;row++)out.set(pixels.subarray(row*region.width*4,(row+1)*region.width*4),((y+row)*width+x)*4)
        }
      }finally{this.memory.release(tile)}
    }
  }

  /** Reuse decoded cel recordings across output tiles with bounded LRU. */
  private local(layer:ImageDocumentLayer,mask=false):Float32Array {
    const key=(mask?'m:':'c:')+layer.id,previous=this.cache.get(key)
    if(previous){this.cache.delete(key);this.cache.set(key,previous);return previous}
    const estimate=this.doc.width*this.doc.height*(mask?4:16)
    while(this.cachedBytes+estimate>LOCAL_CACHE_BYTES&&this.cache.size){
      const [old,value]=this.cache.entries().next().value!
      this.cache.delete(old);this.cachedBytes-=value.byteLength;this.memory.release(value)
    }
    const m=mask?layer.mask:undefined
    const base=m?.scope==='all'?m.base:m?.frameBases?.[this.frame]
    const cel=m?(m.scope==='all'?m.allCel:m.cels[this.frame]):layer.cels[this.frame]
    const samples=this.countedCels.has(key)?{count:0}:this.samples
    const result=replayFloatCel(this.doc,cel,this.sources,this.memory,samples,mask?{base}:undefined)
    this.countedCels.add(key)
    this.cache.set(key,result);this.cachedBytes+=result.byteLength
    return result
  }

  /** Resolve and optionally filter the mask independently of layer color. */
  private mask(layer:ImageDocumentLayer,region:PixelRegion,raw=false):Float32Array {
    const m=layer.mask
    if(!m||!raw&&(!m.enabled||m.density===0)){
      const opaque=this.memory.allocate(region.width*region.height)
      opaque.fill(1);return opaque
    }
    const base=m.scope==='all'?m.base:m.frameBases?.[this.frame]
    const radius=raw?0:Math.ceil(3*m.feather),needed=expand(region,radius,radius,this.doc,'clamp')
    let alpha=project(this.local(layer,true),this.doc,needed,imageLayerMatrix(this.doc,layer.id,true),1,this.memory,base?0:1)
    if(raw)return alpha
    if(m.inverted)for(let i=0;i<alpha.length;i++)alpha[i]=1-alpha[i]
    const filtered=gaussianBlur(alpha,needed.width,needed.height,1,m.feather,'clamp',this.memory)
    if(filtered!==alpha)this.memory.release(alpha)
    alpha=crop(filtered,needed,region,1,this.memory)
    const density=m.density??1
    if(density!==1)for(let i=0;i<alpha.length;i++)alpha[i]=1+(alpha[i]-1)*density
    return alpha
  }

  /** Evaluate filters in authored order. Recursion asks upstream for the
   * necessary halo per stage, then crops back to the caller's exact footprint. */
  private effectLayer(layer:ImageDocumentLayer,region:PixelRegion,effects:readonly ImageEffect[],count=effects.length):Float32Array {
    if(!count)return layer.kind==='group'?this.stack(layer.id,region):project(this.local(layer),this.doc,region,imageLayerMatrix(this.doc,layer.id),4,this.memory)
    const effect=effects[count-1],halo=imageEffectHalo(effect),needed=expand(region,halo.x,halo.y,this.doc,effect.boundary??'transparent')
    const input=this.effectLayer(layer,needed,effects,count-1)
    const filtered=applyImageEffect(input,needed.width,needed.height,effect,this.memory)
    if(filtered!==input)this.memory.release(input)
    return crop(filtered,needed,region,4,this.memory)
  }

  /** Composite sibling layers back-to-front. Group opacity scales one
   * premultiplied group result and is never inherited by its children. */
  private stack(parent:string,region:PixelRegion,only?:string):Float32Array {
    const target=this.memory.allocate(region.width*region.height*4)
    for(const layer of this.children.get(parent)??[]){
      if((only?layer.id!==only:!layer.visible)||!layer.opacity||layer.fill===0)continue
      const content=this.effectLayer(layer,region,layer.effects??[])
      const alpha=layer.mask?.enabled?this.mask(layer,region):undefined
      const amount=layer.opacity*(layer.fill??1)
      const mode=layer.blend==='source-over'?'normal':layer.blend
      const blend=layer.blendSpace??this.doc.blendSpace??'display-srgb-v1'
      const dissolve=mode==='dissolve'?createDissolveSampler(layer.dissolveSeed??0,layer.id,this.frame):undefined
      for(let y=0;y<region.height;y++){
        this.memory.check?.()
        for(let x=0;x<region.width;x++){
          const at=y*region.width+x,offset=at*4
          compositeImagePixel(target,offset,content,offset,mode,blend,amount*(alpha?.[at]??1),dissolve?.(region.x+x,region.y+y))
        }
      }
      if(alpha)this.memory.release(alpha)
      this.memory.release(content)
    }
    return target
  }
}
