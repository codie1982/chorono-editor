import { Matrix2D } from '../../../geometry/Matrix2D'
import { ringContains } from '../../../geometry/planar/contours'
import { accumulateImageStrokeCoverage } from '../brush'
import { isImageCoverageRef } from '../sourceReferences'
import type { ImageCel, ImageClip, ImageCoverageRef, ImageOperation, ImagePlacement, ImagePixelMove, ImageStroke } from '../types'
import { rgba8ToFloat, srgbToLinear } from './color'
import { readImageSample, type ImageKernelOptions } from './sampling'

export interface ImageRasterSource { width:number; height:number; data:Uint8ClampedArray }
export type ImageRasterSources=ReadonlyMap<string,ImageRasterSource>
export interface RasterSize { width:number; height:number }
type CoverageSampler=(x:number,y:number)=>number

/** Read an immutable alpha PNG in its own pixel coordinates, with zero
 * outside its crop. Byte coverage is linear and uses no color transform. */
export function snapshotSampler(ref:ImageCoverageRef,sources:ImageRasterSources):CoverageSampler {
  const source=sources.get(ref.assetId)
  if(!source||source.width!==ref.width||source.height!==ref.height)throw new Error('Alpha coverage is not ready: '+ref.assetId)
  const {width,height,data}=source, matrix=ref.matrix?new Matrix2D(...ref.matrix):Matrix2D.identity()
  const at=(x:number,y:number)=>x<0||y<0||x>=width||y>=height?0:data[(y*width+x)*4+3]/255
  return (x,y)=>{
    const u=matrix.a*x+matrix.c*y+matrix.e-ref.x-.5,v=matrix.b*x+matrix.d*y+matrix.f-ref.y-.5
    const i=Math.floor(u),j=Math.floor(v),dx=u-i,dy=v-j
    const first=at(i,j)*(1-dx)+at(i+1,j)*dx,second=at(i,j+1)*(1-dx)+at(i+1,j+1)*dx
    return first*(1-dy)+second*dy
  }
}

/** Resolve v5 raster selection coverage in layer-local pixel edges. The 4×4
 * samples implement antialiasing; rectangles and compound paths share parity. */
function selectionSampler(clip:ImageClip|undefined,sources:ImageRasterSources):CoverageSampler {
  if(!clip)return ()=>1
  if(isImageCoverageRef(clip))return snapshotSampler(clip,sources)
  const rings='rings' in clip?clip.rings:[clip]
  return (x,y)=>{
    let covered=0
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const point={x:x+(i+.5)/4-.5,y:y+(j+.5)/4-.5}
      let inside=false
      for(const ring of rings)if(ringContains(ring,point))inside=!inside
      if(inside)covered++
    }
    return covered/16
  }
}

/** Source-over for one premultiplied sample in the cel's linear buffer. */
function paint(target:Float32Array,offset:number,r:number,g:number,b:number,a:number):void {
  const keep=1-a
  target[offset]=r+target[offset]*keep
  target[offset+1]=g+target[offset+1]*keep
  target[offset+2]=b+target[offset+2]*keep
  target[offset+3]=a+target[offset+3]*keep
}

/** Backward sample the placed image in local pixels; interpolation applies
 * equally to premultiplied color and alpha. */
function place(target:Float32Array,size:RasterSize,op:ImagePlacement,sources:ImageRasterSources,options:ImageKernelOptions):void {
  const input=sources.get(op.assetId)
  if(!input)throw new Error('Image source is not ready: '+op.assetId)
  const float=options.allocate!(input.data.length)
  try{
    rgba8ToFloat(input.data,float)
    const matrix=op.matrix?new Matrix2D(...op.matrix).invert():Matrix2D.identity()
    const sx=input.width/op.width,sy=input.height/op.height
    const sample=(x:number,y:number,c:number)=>readImageSample(float,input.width,input.height,4,x,y,c,'clamp')
    for(let y=0;y<size.height;y++){
      options.check?.()
      for(let x=0;x<size.width;x++){
        const px=x+.5,py=y+.5
        const u=matrix.a*px+matrix.c*py+matrix.e,v=matrix.b*px+matrix.d*py+matrix.f
        if(u<0||v<0||u>=op.width||v>=op.height)continue
        const i=u*sx-.5,j=v*sy-.5
        paint(target,(y*size.width+x)*4,sample(i,j,0),sample(i,j,1),sample(i,j,2),sample(i,j,3))
      }
    }
  }finally{options.release!(float)}
}

/** Capture weighted pixels before clearing, so overlapping bounds read the
 * complete original. Op matrix is local affine followed by local delta. */
function move(target:Float32Array,size:RasterSize,op:ImagePixelMove,sources:ImageRasterSources,options:ImageKernelOptions):void {
  const {width,height}=size
  const matrix=Matrix2D.translation(op.delta.x,op.delta.y)
    .multiply(op.matrix?new Matrix2D(...op.matrix):Matrix2D.identity())
  if(matrix.a===1&&matrix.b===0&&matrix.c===0&&matrix.d===1&&matrix.e===0&&matrix.f===0)return
  const inverse=matrix.invert(),coverage=selectionSampler(op.clip,sources),captured=options.allocate!(target.length)
  try{
    for(let y=0;y<height;y++){
      options.check?.()
      for(let x=0;x<width;x++){
        const weight=coverage(x+.5,y+.5),offset=(y*width+x)*4
        for(let c=0;c<4;c++){
          captured[offset+c]=target[offset+c]*weight
          if(!op.copy)target[offset+c]*=1-weight
        }
      }
    }
    const sample=(x:number,y:number,c:number)=>readImageSample(captured,width,height,4,x,y,c,'transparent')
    for(let y=0;y<height;y++){
      options.check?.()
      for(let x=0;x<width;x++){
        const px=x+.5,py=y+.5
        const u=inverse.a*px+inverse.c*py+inverse.e-.5,v=inverse.b*px+inverse.d*py+inverse.f-.5
        const a=sample(u,v,3)
        if(a)paint(target,(y*width+x)*4,sample(u,v,0),sample(u,v,1),sample(u,v,2),a)
      }
    }
  }finally{options.release!(captured)}
}

/** Collect one complete stroke into a scalar surface, accumulating each dab
 * by 1−product(1−coverage·flow). Opacity and clip apply in the final ink pass. */
function brush(ink:Float32Array,size:RasterSize,stroke:ImageStroke,samples:{count:number},check?:()=>void):void {
  accumulateImageStrokeCoverage(ink,size.width,size.height,stroke,{onDab:()=>{
    if(++samples.count>250000)throw new RangeError('Image frame exceeds 250,000 brush samples.')
    if((samples.count&63)===0)check?.()
  }})
}

/** Apply flat ink to a scalar mask or RGBA cel. Source color parses from the
 * validated recipe, and source alpha always travels with RGB. */
function applyInk(target:Float32Array,size:RasterSize,op:Extract<ImageOperation,{kind:'fill'|'stroke'}>,
  mask:boolean,coverage:CoverageSampler,ink:Float32Array|undefined,check?:()=>void):void {
  const {width,height}=size
  const color=Number.parseInt(op.color.slice(1),16)
  const r=srgbToLinear((color>>16)/255),g=srgbToLinear((color>>8&255)/255),b=srgbToLinear((color&255)/255)
  for(let y=0;y<height;y++){
    check?.()
    for(let x=0;x<width;x++){
      const pixel=y*width+x,amount=op.opacity*(ink?.[pixel]??1)
      if(!amount)continue
      const a=amount*coverage(x+.5,y+.5)
      if(!a)continue
      if(mask)target[pixel]+=((op.mode==='erase'?0:1)-target[pixel])*a
      else if(op.mode==='erase'){
        for(let c=0;c<4;c++)target[pixel*4+c]*=1-a
      }else paint(target,pixel*4,r*a,g*a,b*a,a)
    }
  }
}

/** Replay a raw cel in layer-local pixels. When a mask is requested, initialize
 * its scalar plane to its snapshot or opaque coverage. All mutable scratch is
 * leased by the caller. The returned buffer is owned by the caller. */
export function replayFloatCel(size:RasterSize,cel:ImageCel|undefined,sources:ImageRasterSources,
  options:ImageKernelOptions,samples:{count:number},mask?:{base?:ImageCoverageRef}):Float32Array {
  const {width,height}=size
  const target=options.allocate!(width*height*(mask?1:4))
  try{
    if(mask?.base){
      const coverage=snapshotSampler(mask.base,sources)
      for(let y=0;y<height;y++){
        options.check?.()
        for(let x=0;x<width;x++)target[y*width+x]=coverage(x+.5,y+.5)
      }
    }else if(mask)target.fill(1)
    for(const op of cel?.operations??[]){
      if(op.kind==='image'){place(target,size,op,sources,options);continue}
      if(op.kind==='pixels'){move(target,size,op,sources,options);continue}
      const coverage=selectionSampler(op.clip,sources)
      const ink=op.kind==='stroke'?options.allocate!(width*height):undefined
      try{
        if(op.kind==='stroke')brush(ink!,size,op,samples,options.check)
        applyInk(target,size,op,!!mask,coverage,ink,options.check)
      }finally{if(ink)options.release!(ink)}
    }
    return target
  }catch(error){options.release!(target);throw error}
}
