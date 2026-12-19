import type { ModelTextureSurfaceTarget } from '../../model3d/inspection/types'
import type { TextureFaceIdDomain } from '../../model3d/texture/textureFaceIds'
import type { ModelTextureSet } from '../../model3d/texture/modelTextureSets'
import type { TextureBrush, TextureLayer, TextureStroke } from '../../model3d/texture/textureLayerSource'
import { textureScreenBounds } from '../../model3d/texture/textureSurfaceProjection'
import { textureSurfaceWorker } from '../../model3d/texture/TextureSurfaceWorkerClient'
import { visitUvOverlaps } from '../../model3d/uv/validateUvLayout'
import type { UvPoint } from '../../model3d/uv/modelUvChannels'
import type { JsonObject } from '../protocol'
import type { InspectorSnapshot } from '../model3d/modelExchange'

export interface Surface {
  target: ModelTextureSurfaceTarget
  sizes: Readonly<Record<number,UvPoint>>
  faces?: TextureFaceIdDomain
  snapshot?: InspectorSnapshot
}

/** Face masks cannot disambiguate texels sampled by an unselected polygon.
 * Test strict intersections in global UV space. Shared edges and distinct UDIM
 * pages are allowed. An incomplete scan cannot authorize a restricted stroke. */
export function checkCoverage(domain:TextureFaceIdDomain,ids:readonly string[]){
  const selected=new Set(ids)
  const available=new Set(domain.triangles.map(t=>t.id))
  if(domain.partial||ids.some(id=>!available.has(id)))throw Error('Unknown or unavailable target face.')
  const triangles=domain.triangles.map(t=>({faceId:t.id,uv:t.uv}))
  const complete=visitUvOverlaps(triangles.filter(t=>selected.has(t.faceId)),triangles.filter(t=>!selected.has(t.faceId)),
    (a,b)=>{throw Error('Shared UV coverage between '+a.faceId+' and '+b.faceId+'. Separate the islands first.')},
    250000,(a,b)=>selected.has(a)===selected.has(b))
  if(!complete)throw Error('Face coverage check exceeded its comparison budget.')
}

/** Build one immutable tile or camera stroke from validated client samples.
 * Only the native inspector can supply projected triangles. The worker stops
 * with the request and no partial patches reach the set. */
async function stroke(input:JsonObject,surface:Surface,signal:AbortSignal):Promise<TextureStroke>{
  const {diameter,value,spacing=.2,opacity=1,flow=1,hardness=1,points,tile=1001}=input
  const brush:TextureBrush={operation:input.erase?'erase':'paint',diameter,value,spacing,opacity,flow,hardness}
  if(input.kind==='stroke'){
    const resolution=surface.sizes[tile]
    if(!resolution)throw Error('Unknown texture tile.')
    return {...brush,tile,resolution,points}
  }
  const [w,h]=input.frame
  if(w>4096||h>4096||points.some(([x,y,p]:number[])=>x>w||y>h||p>1))throw Error('Invalid surface brush samples or frame size.')
  const [l,t,r,b]=textureScreenBounds(points), radius=diameter/2
  const {model,source,lookup}=surface.snapshot!
  const frame=source.inspector?.captureTextureSurface?.(model,surface.target,w,h,
    [Math.max(0,l-radius),Math.max(0,t-radius),Math.min(w,r+radius),Math.min(h,b+radius)],{camera:input.camera},lookup)
  if(!frame)throw Error('Surface projection unavailable on this assignment.')
  const result=await textureSurfaceWorker.execute({frame,brush,points,tiles:Object.keys(surface.sizes).map(Number)},signal)
  if(!result.stroke||result.outsideTiles)throw Error('Brush missed the surface or reached an unregistered tile.')
  return result.stroke
}

/** Apply one command to the requested channel layer, preserving source image
 * bindings and the opposite mask/color stream. The set writer validates the
 * complete layer tree, brush ranges and document budgets before publication. */
export async function paintTexture(set:ModelTextureSet,input:JsonObject,surface:Surface,signal:AbortSignal):Promise<ModelTextureSet>{
  const layers=set.layers??[]
  const {kind,layerId,port,name,fill,enabled,opacity,blend}=input
  if(kind==='addLayer'){
    const base={id:'tl_'+crypto.randomUUID().replaceAll('-',''),name,port,opacity:opacity??1,enabled:true}
    const layer:TextureLayer=fill===undefined?{...base,kind:'paint',strokes:[]}:{...base,kind:'fill',value:fill}
    return {...set,layers:[...layers,layer]}
  }
  const current=layers.find(layer=>layer.id===layerId)
  if(!current)throw Error('Unknown Texture Set layer.')
  let next:TextureLayer
  if(kind==='patchLayer'){
    if([opacity,blend,enabled].every(field=>field===undefined))throw Error('No layer changes.')
    next={...current,opacity:opacity??current.opacity,enabled:enabled??current.enabled,blend:blend??current.blend}
  }else if(kind==='clearMask')next={...current,mask:undefined}
  else if(kind==='paintMask'||kind==='faceMask'){
    if(current.mask)throw Error('Explicitly clear the existing mask first.')
    if(kind==='paintMask')next={...current,mask:{source:{kind:'paint',value:input.value,strokes:[]},effects:[]}}
    else{
      if(!surface.faces)throw Error('Face IDs unavailable.')
      checkCoverage(surface.faces,input.faceIds)
      next={...current,mask:{source:{kind:'faceIds',ids:input.faceIds,topology:surface.faces.topology},effects:[]}}
    }
  }else{
    const mask=current.mask
    if(mask?.source.kind==='faceIds'){
      if(!surface.faces||surface.faces.topology!==mask.source.topology)throw Error('Stale face mask.')
      checkCoverage(surface.faces,mask.source.ids)
    }
    const mark=await stroke(input,surface,signal)
    if(input.mask){
      if(mask?.source.kind!=='paint')throw Error('Choose a painted mask.')
      next={...current,mask:{...mask,source:{...mask.source,strokes:[...mask.source.strokes,mark]}}}
    }else{
      if(current.kind!=='paint')throw Error('Choose a paint layer.')
      next={...current,strokes:[...current.strokes,mark]}
    }
  }
  return {...set,layers:layers.map(layer=>layer===current?next:layer)}
}
