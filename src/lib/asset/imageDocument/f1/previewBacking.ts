import type { ImageAffine, ImageCel, ImageClip, ImageMask, ImageOperation, LayeredImageDocument } from '../types'
import { isImageCoverageRef } from '../sourceReferences'
import type { ImageEffect } from './effects'

/** Derive a private interaction backing, using the same uniform scale in
 * document pixels and local cels. Original asset coordinates do not change.
 * No result or derived edit is persisted and full output uses the original. */
export function imagePreviewBacking(document:LayeredImageDocument,maxSide=512):LayeredImageDocument {
  const scale=Math.min(1,maxSide/Math.max(document.width,document.height))
  if(scale===1)return document
  const point=<T extends {x:number;y:number}>(p:T):T=>({...p,x:p.x*scale,y:p.y*scale})
  const affine=([a,b,c,d,x,y]:ImageAffine):ImageAffine=>[a,b,c,d,x*scale,y*scale]
  function clip(value:ImageClip):ImageClip {
    if(isImageCoverageRef(value)){
      const [a,b,c,d,x,y]=value.matrix??[1,0,0,1,0,0]
      return {...value,matrix:[a/scale,b/scale,c/scale,d/scale,x,y]}
    }
    return 'rings' in value?{rings:value.rings.map(ring=>ring.map(point))}:value.map(point)
  }
  function operation(value:ImageOperation):ImageOperation {
    if(value.kind==='image')return {...value,width:value.width*scale,height:value.height*scale,matrix:value.matrix&&affine(value.matrix)}
    const area=value.clip&&clip(value.clip)
    if(value.kind==='pixels')return {...value,clip:area!,delta:point(value.delta),matrix:value.matrix&&affine(value.matrix)}
    if(value.kind==='stroke')return {...value,clip:area,size:value.size*scale,points:value.points.map(point)}
    return {...value,clip:area}
  }
  const cel=(value:ImageCel):ImageCel=>({operations:value.operations.map(operation)})
  const cels=(value:Readonly<Record<string,ImageCel>>)=>Object.fromEntries(Object.entries(value).map(([id,item])=>[id,cel(item)]))
  function mask(value:ImageMask):ImageMask {
    return {...value,feather:value.feather*scale,matrix:affine(value.matrix),cels:cels(value.cels),
      allCel:value.allCel&&cel(value.allCel),base:value.base&&clip(value.base) as ImageMask['base'],
      frameBases:value.frameBases&&Object.fromEntries(Object.entries(value.frameBases).map(([id,item])=>[id,clip(item) as typeof item]))}
  }
  function effect(value:ImageEffect):ImageEffect {
    const params=value.params
    if(value.operator==='gaussianBlur')return {...value,params:{...params,sigma:params.sigma*scale}}
    if(value.operator==='boxBlur')return {...value,params:{...params,radius:Math.round(params.radius*scale)}}
    if(value.operator==='motionBlur')return {...value,params:{...params,length:params.length*scale}}
    return value
  }
  return {...document,width:Math.max(1,Math.round(document.width*scale)),height:Math.max(1,Math.round(document.height*scale)),
    layers:document.layers.map(layer=>({...layer,cels:cels(layer.cels),mask:layer.mask&&mask(layer.mask),effects:layer.effects?.map(effect),
      transform:{...point(layer.transform),anchorX:layer.transform.anchorX*scale,anchorY:layer.transform.anchorY*scale}}))}
}
