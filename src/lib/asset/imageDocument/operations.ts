import type { ImageCel, ImageDocumentLayer, ImageMask, LayeredImageDocument, ImageOperation } from './types'
import type { ImageBlendSpace } from './f1/blend'
import type { SceneGuide } from '../../geometry/guides/SceneGuide'
import { makeGuideData } from '../../geometry/guides/sceneGuideData'
import { assertImageDocument } from './validation'
import { Matrix2D } from '../../geometry/Matrix2D'
import { layerTransformMatrix } from '../../geometry/layerTransformMatrix'
const identity=()=>({x:0,y:0,rotationDeg:0,scaleX:1,scaleY:1,anchorX:0,anchorY:0})
/** Fresh source IDs; no runtime objects or asset allocation. */
export function imageId():string{return 'img_'+crypto.randomUUID()}
/** New transparent fixed-canvas document. Legacy fixtures and consumers can
 * explicitly request the old Canvas2D profile, which remains readable. */
export function newImageDocument(width=512,height=512,name='Untitled image',profile:'f1'|'legacy'='f1'):LayeredImageDocument {
  const document:LayeredImageDocument={schemaVersion:profile==='f1'?5:1,id:imageId(),name,width,height,fps:12,frames:[imageId()],layers:[],
    ...(profile==='f1'?{blendSpace:'display-srgb-v1'}:{})}
  return editImageDocument(document,{kind:'addLayer',name:'Paint layer'})
}
export type ImageEdit =
  |{kind:'addLayer';name:string;group?:boolean;parentId?:string}
  |{kind:'patchLayer';id:string;patch:Partial<Omit<ImageDocumentLayer,'id'|'cels'|'kind'>>}
  |{kind:'duplicateLayer';id:string;name?:string}
  |{kind:'removeLayer';id:string}
  |{kind:'moveLayer';id:string;direction:-1|1}
  |{kind:'operation';id:string;frame:string;mask:boolean;operation:ImageOperation}
  |{kind:'mask';id:string;action:'add'|'remove'|'toggle'|'invert'|'link';scope?:'all'|'frame'}
  |{kind:'maskScope';id:string;scope:'all'|'frame';frame:string}
  |{kind:'upgrade';blendSpace?:ImageBlendSpace}
  |{kind:'copyCel'|'moveCel';id:string;from:string;frame:string;replace?:boolean}
  |{kind:'setFrameDuration';frame:string;ticks:number}
  |{kind:'addFrame';from?:string}
  |{kind:'removeFrame';id:string}
  |{kind:'moveFrame';id:string;direction:-1|1}
  |{kind:'metadata';name?:string;fps?:number;blendSpace?:ImageBlendSpace}
  |{kind:'guides';guides:readonly SceneGuide[]}

/** Copy a recipe to a new frame. Immutable bitmap dependencies remain shared. */
function copyCel(cel:ImageCel):ImageCel {
  return {operations:cel.operations.map(op=>({...op,id:imageId()}))}
}

/** Copy an entire layer subtree beside the original. Renew operation, effect
 * and layer IDs but keep immutable image/coverage sources and frame IDs. */
function duplicateLayer(document:LayeredImageDocument, layer:ImageDocumentLayer, name?:string) {
  const ids = new Map([[layer.id,imageId()]])
  for (let size = 0; size !== ids.size;) {
    size = ids.size
    for (const item of document.layers)
      if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) ids.set(item.id,imageId())
  }
  const cels = (items:ImageDocumentLayer['cels']) =>
    Object.fromEntries(Object.entries(items).map(([id,cel]) => [id,copyCel(cel)]))
  const copies = document.layers.filter(item => ids.has(item.id)).map(item => ({
    ...item, id:ids.get(item.id)!, name:item === layer ? name ?? (layer.name.slice(0,90)+' copy') : item.name,
    parentId:item.parentId && (ids.get(item.parentId) ?? item.parentId), cels:cels(item.cels),
    effects:item.effects?.map(effect => ({...effect,id:imageId()})),
    mask:item.mask && {...item.mask,cels:cels(item.mask.cels),allCel:item.mask.allCel && copyCel(item.mask.allCel)},
  }))
  const layers = [...document.layers]
  layers.splice(layers.indexOf(layer)+1,0,...copies)
  return {...document,layers}
}

/** Promote the selected mask frame to a common source, or duplicate the
 * common source across frames with independent editable operation IDs. */
function maskScope(mask:ImageMask,scope:'all'|'frame',frame:string,frames:readonly string[]):ImageMask {
  if(scope===(mask.scope??'frame'))return mask
  if(scope==='all')return {...mask,scope,base:mask.frameBases?.[frame],allCel:mask.cels[frame],cels:{},frameBases:undefined}
  const cel=mask.allCel,base=mask.base
  return {...mask,scope,base:undefined,allCel:undefined,
    cels:cel?Object.fromEntries(frames.map(id=>[id,id===frame?cel:copyCel(cel)])):{},
    frameBases:base?Object.fromEntries(frames.map(id=>[id,base])):undefined}
}
/** Immutable native image command calculation. Source/frame order is authored
 * back-to-front; a frame copy deep-copies recipe IDs. Locks protect content,
 * mask and structure edits; visibility/name/unlock remain deliberate controls.
 * All mutations validate before returning; input is never changed. */
export function editImageDocument(source:LayeredImageDocument,edit:ImageEdit):LayeredImageDocument {
  let next=source
  const layer='id' in edit?source.layers.find(l=>l.id===edit.id):undefined
  const writable=()=>{let current=layer;while(current){if(current.locked)throw new Error('Unlock the layer and its group first.');current=source.layers.find(l=>l.id===current!.parentId)}}
  const replace=(patch:Partial<ImageDocumentLayer>)=>{if(!layer)throw new Error('Select an image layer.');next={...source,layers:source.layers.map(l=>l.id===layer.id?{...l,...patch}:l)}}
  switch(edit.kind){
    case 'addLayer': {const id=imageId();next={...source,layers:[...source.layers,{id,name:edit.name,kind:edit.group?'group':'raster',parentId:edit.parentId,visible:true,locked:false,opacity:1,blend:source.schemaVersion===5?'normal':'source-over',transform:identity(),cels:{}}]};break}
    case 'patchLayer':if(Object.keys(edit.patch).some(k=>!['name','visible','locked'].includes(k)))writable();replace(edit.patch);break
    case 'duplicateLayer':
      writable()
      if(!layer)throw new Error('Select an image layer.')
      next=duplicateLayer(source,layer,edit.name)
      break
    case 'removeLayer':{writable();const removed=new Set([edit.id]);let old=0;while(old!==removed.size){old=removed.size;source.layers.forEach(l=>{if(l.parentId&&removed.has(l.parentId))removed.add(l.id)})}next={...source,layers:source.layers.filter(l=>!removed.has(l.id))};break}
    case 'moveLayer':{writable();const siblings=source.layers.filter(l=>l.parentId===layer?.parentId),at=siblings.findIndex(l=>l.id===edit.id),other=siblings[at+edit.direction];if(!other)return source
      const items=[...source.layers],a=items.findIndex(l=>l.id===edit.id),b=items.indexOf(other);[items[a],items[b]]=[items[b],items[a]];next={...source,layers:items};break}
    case 'operation':{writable();if(!layer||!edit.mask&&layer.kind!=='raster'||!source.frames.includes(edit.frame))throw new Error('Choose a raster layer and frame.')
      if(edit.operation.kind==='pixels'&&edit.mask)throw new Error('Pixel moves require the image target, not a mask.')
      if(edit.mask&&!layer.mask)throw new Error('Add a layer mask first.')
      const mask=edit.mask?layer.mask:undefined
      const all=mask?.scope==='all'
      const cels=mask?.cels??layer.cels
      const cel=all?mask.allCel:cels[edit.frame]
      const updated={operations:[...(cel?.operations??[]),edit.operation]}
      const celsPatch=all?{}:{cels:{...cels,[edit.frame]:updated}}
      replace(mask?{mask:{...mask,...celsPatch,...(all?{allCel:updated}:{})}}:celsPatch)
      const op=edit.operation
      if(source.schemaVersion<4&&op.kind!=='image'&&op.clip&&'rings' in op.clip)next={...next,schemaVersion:4}
      else if(source.schemaVersion<3&&(op.kind==='image'||op.kind==='pixels')&&op.matrix)next={...next,schemaVersion:3}
      else if(edit.operation.kind==='pixels'&&source.schemaVersion===1)next={...next,schemaVersion:2}
      break}
    case 'mask':{writable();if(!layer)throw new Error('Select a layer.')
      const mask=layer.mask
      if(edit.action==='add'){if(mask)return source
        replace({mask:{enabled:true,inverted:false,linked:true,feather:0,matrix:[1,0,0,1,0,0],cels:{},
          ...(source.schemaVersion===5?{scope:edit.scope??'all',density:1}:{})}});break}
      if(!mask)throw new Error('Add a mask first.')
      if(edit.action==='remove'){replace({mask:undefined});break}
      if(edit.action==='link'){const matrix=new Matrix2D(...mask.matrix),t=layerTransformMatrix(layer.transform),m=mask.linked?t.multiply(matrix):t.invert().multiply(matrix)
        replace({mask:{...mask,linked:!mask.linked,matrix:[m.a,m.b,m.c,m.d,m.e,m.f]}})}
      else replace({mask:{...mask,[edit.action==='toggle'?'enabled':'inverted']:edit.action==='toggle'?!mask.enabled:!mask.inverted}});break}
    case 'maskScope':{
      writable()
      if(source.schemaVersion!==5||!layer?.mask||!source.frames.includes(edit.frame))throw new Error('Choose a mask and its frame.')
      const mask=maskScope(layer.mask,edit.scope,edit.frame,source.frames)
      if(mask===layer.mask)return source
      replace({mask})
      break
    }
    case 'upgrade':{
      if(source.schemaVersion===5)return source
      next={...source,schemaVersion:5,blendSpace:edit.blendSpace??'display-srgb-v1',layers:source.layers.map(l=>({
        ...l,blend:l.blend==='source-over'?'normal':l.blend,fill:1,
        ...(l.mask?{mask:{...l.mask,scope:'frame',density:1}}:{})
      }))}
      break
    }
    case 'copyCel':
    case 'moveCel':{
      writable()
      if(layer?.kind!=='raster'||!source.frames.includes(edit.from)||!source.frames.includes(edit.frame)||edit.frame===edit.from)
        throw Error('Choose two distinct frames of a raster layer.')
      const cel=layer.cels[edit.from]
      if(!cel?.operations.length)throw Error('Source cel is empty.')
      if(layer.cels[edit.frame]?.operations.length&&!edit.replace)throw Error('Destination cel is occupied.')
      const cels={...layer.cels,[edit.frame]:edit.kind==='moveCel'?cel:copyCel(cel)}
      if(edit.kind==='moveCel')delete cels[edit.from]
      replace({cels})
      break
    }
    case 'setFrameDuration':{
      if(!source.frames.includes(edit.frame))throw Error('Frame is missing.')
      const frameHolds={...source.frameHolds,[edit.frame]:edit.ticks}
      if(edit.ticks===1)delete frameHolds[edit.frame]
      next={...source,frameHolds}
      break
    }
    case 'addFrame':{const frame=imageId();if(edit.from&&!source.frames.includes(edit.from))throw new Error('Frame is missing.')
      const copy=(cels:ImageDocumentLayer['cels'])=>edit.from&&cels[edit.from]?{...cels,[frame]:copyCel(cels[edit.from])}:cels
      next={...source,frames:[...source.frames,frame],
        ...(edit.from&&source.frameHolds&&Object.hasOwn(source.frameHolds,edit.from)
          ?{frameHolds:{...source.frameHolds,[frame]:source.frameHolds[edit.from]}}:{}),layers:source.layers.map(l=>{
        const mask=l.mask,base=edit.from?mask?.frameBases?.[edit.from]:undefined
        return {...l,cels:copy(l.cels),...(mask&&mask.scope!=='all'?{mask:{...mask,cels:copy(mask.cels),
          ...(base?{frameBases:{...mask.frameBases,[frame]:base}}:{})}}:{})}
      })};break}
    case 'removeFrame':{if(source.frames.length===1)throw new Error('Keep at least one frame.')
      const clean=<T>(cels:Readonly<Record<string,T>>)=>Object.fromEntries(Object.entries(cels).filter(([id])=>id!==edit.id))
      next={...source,frameHolds:source.frameHolds&&clean(source.frameHolds),frames:source.frames.filter(id=>id!==edit.id),layers:source.layers.map(l=>({...l,cels:clean(l.cels),
        ...(l.mask&&l.mask.scope!=='all'?{mask:{...l.mask,cels:clean(l.mask.cels),
          ...(l.mask.frameBases?{frameBases:clean(l.mask.frameBases)}:{})}}:{})}))};break}
    case 'moveFrame':{const frames=[...source.frames],a=frames.indexOf(edit.id),b=a+edit.direction;if(a<0||b<0||b>=frames.length)return source;[frames[a],frames[b]]=[frames[b],frames[a]];next={...source,frames};break}
    case 'guides':next={...source,editorGuides:makeGuideData(source.editorGuides,edit.guides)};break
    case 'metadata':next={...source,...(edit.name!==undefined?{name:edit.name}:{}),...(edit.fps!==undefined?{fps:edit.fps}:{}),
      ...(edit.blendSpace!==undefined?{blendSpace:edit.blendSpace}:{})};break
  }
  assertImageDocument(next);return next
}
