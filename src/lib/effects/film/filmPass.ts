import { floatToRgba8, rgba8ToFloat, srgbToLinear } from '../../asset/imageDocument/f1/color'
import { parseAnimatableColor } from '../../color/ColorValue'
import { withCanvasSurfaceResult, type CanvasSurfaceAllocator } from '../../render/resources/CanvasSurfaceScope'
import type { EffectDefinition, EffectPlugin } from '../EffectRegistry'
import { detailLines, outline } from './contours'
import { filmDefaults, filmLimits, filmTypes, type FilmType } from './fields'
import { contact, emit, grade, vignette, type FilmNumbers, type FilmTile } from './lighting'

/** Resolve safe, finite defaults even on externally supplied projects.
 * Pixel fields and tracked anchors may already be projected. Bound their
 * footprint separately from the dimensionless authoring limits. */
function prepare(row:EffectDefinition) {
  const type=row.type as FilmType, defaults=filmDefaults[type]
  const p:FilmNumbers={offsetX:0,offsetY:0}
  for(const [key,fallback] of Object.entries(defaults)){
    if(typeof fallback!=='number')continue
    const value=row.params[key]
    const n=typeof value==='number' && Number.isFinite(value)?value:fallback
    if(key==='widthPx'||key==='lineWidth'||key==='sigma')p[key]=Math.max(0,n)
    else if(key==='centerX'||key==='centerY'||key==='offsetX'||key==='offsetY')p[key]=n
    else {
      const [min,max]=filmLimits[key]??[0,1]
      p[key]=Math.max(min,Math.min(max,n))
    }
  }
  const c=parseAnimatableColor(row.params.color)??{r:0,g:0,b:0,a:255}
  const tint=[c.r,c.g,c.b].map(v=>srgbToLinear(v/255))
  const options={...defaults,...row.params} as Record<string,unknown>
  const opacity=c.a/255*(p.opacity??p.strength??p.gain??1)
  const contactMode=options.lightMode==='contact'
  const pad=type==='filmLight'&&!contactMode?Math.ceil(p.sigma*3)
    : Math.ceil(p.widthPx??p.lineWidth??0)
  const skip=opacity===0 || (type==='filmOutline' && p.widthPx===0) ||
    (type==='filmGrade' && p.ev===0 && p.warmth===0 && p.hue===0 && p.gamma===1 && p.saturation===1 &&
      p.gainR===1 && p.gainG===1 && p.gainB===1 && !p.liftR && !p.liftG && !p.liftB)
  return {type,p,tint,options,opacity,pad,contactMode,skip}
}
type Step=ReturnType<typeof prepare>

/** Apply consecutive film effects to borrowed linear premultiplied pixels.
 * Keep energy independent until the Canvas SDR boundary. A transparent
 * receiver cannot encode unassociated emission in an ordinary PNG. */
function shade(data:Float32Array,tile:FilmTile,steps:Step[]) {
  let energy:Float32Array|undefined
  for(const {type,p,tint,options,opacity,contactMode} of steps){
    switch(type){
      case 'filmOutline': outline(data,tile.w,tile.h,p.widthPx,String(options.placement),tint,opacity); break
      case 'filmLines': detailLines(data,energy,tile.w,tile.h,p.lineWidth,String(options.channel),
        options.lineMode==='lines',p.edgeThreshold,p.edgeSoftness,tint,opacity); break
      case 'filmGrade': grade(data,p); break
      case 'filmVignette': vignette(data,tile,p,tint,opacity); break
      case 'filmLight':
        if(contactMode)contact(data,tile,p,tint,opacity)
        else energy=emit(data,energy,tile,p,tint,opacity)
    }
  }
  if(energy)for(let i=0;i<data.length;i++)data[i]+=energy[i]
}

/** One SDR read and write per strip. The total neighbourhood of all
 * kernels is included on every side. Clamp reads to the actual composition
 * so intermediate effects also see transparent extension at its boundary.
 * Tile dimensions are configurable for deterministic full-frame comparisons. */
export function paintFilm(input:CanvasRenderingContext2D,output:CanvasRenderingContext2D,
  steps:Step[],tileWidth=512,tileHeight=128){
  const {width,height}=input.canvas
  const halo=steps.reduce((n,s)=>n+s.pad,0)
  if(![tileWidth,tileHeight].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Invalid film tile extent.')
  if(halo>256)throw Error('Reduce combined film effect radii to 256 backing pixels or less.')
  for(let y=0;y<height;y+=tileHeight)for(let x=0;x<width;x+=tileWidth){
    const left=Math.max(0,x-halo),top=Math.max(0,y-halo)
    const w=Math.min(width,x+tileWidth+halo)-left,h=Math.min(height,y+tileHeight+halo)-top
    const image=input.getImageData(left,top,w,h)
    const linear=rgba8ToFloat(image.data)
    shade(linear,{x:left,y:top,w,h,width,height},steps)
    floatToRgba8(linear,image.data)
    output.putImageData(image,left,top,x-left,y-top,Math.min(tileWidth,width-x),Math.min(tileHeight,height-y))
  }
}

/** Borrow the source on identity. All other paths return one canvas
 * leased through the caller's pool, including standalone effect previews. */
export function filmBatch(input:HTMLCanvasElement,rows:readonly EffectDefinition[],allocator?:CanvasSurfaceAllocator,
  tileWidth?:number,tileHeight?:number){
  const steps=rows.map(prepare).filter(s=>!s.skip)
  if(!steps.length)return input
  return withCanvasSurfaceResult(allocator,local=>{
    const out=local.create(input.width,input.height)
    paintFilm(input.getContext('2d')!,out.getContext('2d')!,steps,tileWidth,tileHeight)
    return out
  })
}

/** Keep existing stack ordering and backing semantics. Geometry-dependent
 * effects take a full composition input and bound their own scratch tiles. */
export const filmPlugins: EffectPlugin[] = filmTypes.map(type=>({
  type,alphaSafe:true,applyBatch:filmBatch,
  apply:(input,row,allocator)=>filmBatch(input,[row],allocator),
  toBacking(row,{scaleX,scaleY}){
    const params={...row.params}
    for(const k of ['widthPx','lineWidth','offsetX','offsetY','sigma']){
      const n=params[k]
      if(typeof n==='number')params[k]=n*(k==='offsetX'?scaleX:k==='offsetY'?scaleY:(scaleX+scaleY)/2)
    }
    return {...row,params}
  },
}))
