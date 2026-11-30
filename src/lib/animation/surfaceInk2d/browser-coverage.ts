import { emptyScene,newRectLayer } from '../../defaults'
import { CanvasRenderer } from '../../render/CanvasRenderer'
import { drawSurfaceInkMask } from '../../render/surfaceInk2d/SurfaceInkRenderer'
import { newSurfaceInk2D } from '.'
import type { ChronoScene } from '../../types'

/** Real Canvas2D acceptance: alpha, receiver isolation, deterministic seeking,
 * actual white mask, frozen opacity and mask reset through the native renderer.
 * Returned thumbnail is diagnostic output; no source/runtime pixel data persists. */
export function checkSurfaceCoverage():{checks:number;image:string}{
  const base=newRectLayer(),floor={...base,id:'receiver',name:'receiver',transform:{...base.transform,x:40,y:40,anchorX:0,anchorY:0},opacity:.6,size:{width:120,height:30},style:{fill:{type:'solid' as const,color:'#a8a888',opacity:100}},contactSurface2d:{version:1 as const,kind:'segment' as const,a:{x:0,y:0},b:{x:120,y:0}},surfaceInk2d:newSurfaceInk2D()}
  const second={...floor,id:'clean',transform:{...floor.transform,y:100}},foot={...newRectLayer(),id:'foot',type:'group' as const,footContact2d:{version:1 as const,soleOffset:{x:0,y:0},align:true,plants:[{id:'step',surfaceId:'receiver',surfaceT:.5,plantMs:100,releaseMs:600,approachMs:0,departMs:0,rotationOffsetDeg:0}]}}
  const scene:ChronoScene={...emptyScene(),composition:{...emptyScene().composition,width:220,height:160},layers:[floor,second,foot]}
  let checks=0
  const assert=(v:boolean,message:string)=>{if(!v)throw new Error(message);checks++}
  const render=(source:ChronoScene,time:number)=>{const c=document.createElement('canvas');c.width=220;c.height=160;new CanvasRenderer().render(c.getContext('2d')!,source,time,null,new Map(),{renderMode:'preview',background:'transparent'});return c}
  const bytes=(c:HTMLCanvasElement)=>c.getContext('2d')!.getImageData(0,0,220,160).data
  const before=bytes(render(scene,99)),afterCanvas=render(scene,800),after=bytes(afterCanvas)
  let changes=0
  for(let i=0;i<before.length;i+=4){assert(before[i+3]===after[i+3],'Coverage changed receiver alpha');if(before[i]!==after[i]){changes++;const x=(i/4)%220,y=Math.floor(i/4/220);assert(x>=85&&x<=116&&y>=40&&y<=49,'Coverage leaked outside its receiver-local stamp')}}
  assert(changes>30,'No visible footprint material change')
  assert(after[(104*220+100)*4]===before[(104*220+100)*4],'Shared/other receiver was painted')
  const replay=bytes(render(scene,800));assert(replay.every((b,i)=>b===after[i]),'Repeated frame accumulated coverage')
  render(scene,99);const seek=bytes(render(scene,800));assert(seek.every((b,i)=>b===after[i]),'Backward seek changed coverage')
  const reset={...scene,layers:scene.layers.map(l=>l.id==='receiver'?{...l,surfaceInk2d:{...floor.surfaceInk2d,resetTimesMs:[700]}}:l)}
  assert(bytes(render(reset,800)).every((b,i)=>b===before[i]),'Timed reset did not restore receiver appearance')
  const frozen={...scene,layers:scene.layers.map(l=>l.id==='receiver'?{...l,frozen:true}:l)},frozenBytes=bytes(render(frozen,800))
  assert(Math.abs(frozenBytes[(50*220+50)*4+3]-61)<=1,'Forced isolation lost frozen opacity')
  const mask=document.createElement('canvas');mask.width=220;mask.height=160;drawSurfaceInkMask(mask.getContext('2d')!,scene,floor,800)
  const white=mask.getContext('2d')!.getImageData(60,4,1,1).data;assert(white[0]===255&&Math.abs(white[3]-204)<=1,'Coverage preview is not the actual alpha mask')
  return {checks,image:afterCanvas.toDataURL('image/png')}
}
