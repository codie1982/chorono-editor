import type { ImageCel, ImageClip, ImageCoverageRef, ImageMask, ImageOperation, ImagePlacement, LayeredImageDocument } from './types'

/** Distinguish immutable R8 alpha snapshots from vector selections. */
export function isImageCoverageRef(clip:ImageClip|undefined):clip is ImageCoverageRef {
  return !!clip&&'kind' in clip&&clip.kind==='coverage'
}

/** Visit every bitmap reference, including hidden cels and nonactive mask
 * frames. A referenced bitmap's own editable recipe is not visited. */
export function* imageDocumentSources(document:LayeredImageDocument):IterableIterator<ImagePlacement|ImageCoverageRef> {
  for(const layer of document.layers){
    const mask=layer.mask
    if(mask?.base)yield mask.base
    if(mask?.frameBases)yield* Object.values(mask.frameBases)
    const cels=[...Object.values(layer.cels),...Object.values(mask?.cels??{})]
    if(mask?.allCel)cels.push(mask.allCel)
    for(const cel of cels)for(const op of cel.operations){
      if(op.kind==='image')yield op
      else if(isImageCoverageRef(op.clip))yield op.clip
    }
  }
}

/** Remap all bitmap dependencies during publication without changing other
 * IDs or mutating the portable draft supplied by the caller. */
export function remapImageDocumentSources(document:LayeredImageDocument,ids:ReadonlyMap<string,string>):LayeredImageDocument {
  if(!ids.size)return document
  function reference<T extends ImagePlacement|ImageCoverageRef>(value:T):T {
    return {...value,assetId:ids.get(value.assetId)??value.assetId}
  }
  function operation(op:ImageOperation):ImageOperation {
    if(op.kind==='image')return reference(op)
    return isImageCoverageRef(op.clip)?{...op,clip:reference(op.clip)}:op
  }
  const cel=(value:ImageCel):ImageCel=>({operations:value.operations.map(operation)})
  const cels=(values:Readonly<Record<string,ImageCel>>)=>Object.fromEntries(Object.entries(values).map(([id,value])=>[id,cel(value)]))
  const mask=(value:ImageMask):ImageMask=>({...value,cels:cels(value.cels),
    ...(value.base?{base:reference(value.base)}:{}),
    ...(value.allCel?{allCel:cel(value.allCel)}:{}),
    ...(value.frameBases?{frameBases:Object.fromEntries(Object.entries(value.frameBases).map(([id,base])=>[id,reference(base)]))}:{})
  })
  return {...document,layers:document.layers.map(layer=>({...layer,cels:cels(layer.cels),...(layer.mask?{mask:mask(layer.mask)}:{})}))}
}
