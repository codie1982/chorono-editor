import type { ImageDocumentLayer, LayeredImageDocument, ImageOperation } from './types'
import type { SceneGuide } from '../../geometry/guides/SceneGuide'
import { makeGuideData } from '../../geometry/guides/sceneGuideData'
import { assertImageDocument } from './validation'
import { Matrix2D } from '../../geometry/Matrix2D'
import { layerTransformMatrix } from '../../geometry/layerTransformMatrix'
const identity=()=>({x:0,y:0,rotationDeg:0,scaleX:1,scaleY:1,anchorX:0,anchorY:0})
/** Fresh source IDs; no runtime objects or asset allocation. */
export function imageId():string{return 'img_'+crypto.randomUUID()}
/** New transparent fixed-canvas document. Layers and frames have stable IDs. */
export function newImageDocument(width=512,height=512,name='Untitled image'):LayeredImageDocument {
  const document:LayeredImageDocument={schemaVersion:1,id:imageId(),name,width,height,fps:12,frames:[imageId()],layers:[]}
  return editImageDocument(document,{kind:'addLayer',name:'Paint layer'})
}
export type ImageEdit =
  |{kind:'addLayer';name:string;group?:boolean;parentId?:string}
  |{kind:'patchLayer';id:string;patch:Partial<Omit<ImageDocumentLayer,'id'|'cels'|'kind'>>}
  |{kind:'removeLayer';id:string}
  |{kind:'moveLayer';id:string;direction:-1|1}
  |{kind:'operation';id:string;frame:string;mask:boolean;operation:ImageOperation}
  |{kind:'mask';id:string;action:'add'|'remove'|'toggle'|'invert'|'link'}
  |{kind:'addFrame';from?:string}
  |{kind:'removeFrame';id:string}
  |{kind:'moveFrame';id:string;direction:-1|1}
  |{kind:'metadata';name?:string;fps?:number}
  |{kind:'guides';guides:readonly SceneGuide[]}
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
    case 'addLayer': {const id=imageId();next={...source,layers:[...source.layers,{id,name:edit.name,kind:edit.group?'group':'raster',parentId:edit.parentId,visible:true,locked:false,opacity:1,blend:'source-over',transform:identity(),cels:{}}]};break}
    case 'patchLayer':if(Object.keys(edit.patch).some(k=>!['name','visible','locked'].includes(k)))writable();replace(edit.patch);break
    case 'removeLayer':{writable();const removed=new Set([edit.id]);let old=0;while(old!==removed.size){old=removed.size;source.layers.forEach(l=>{if(l.parentId&&removed.has(l.parentId))removed.add(l.id)})}next={...source,layers:source.layers.filter(l=>!removed.has(l.id))};break}
    case 'moveLayer':{writable();const siblings=source.layers.filter(l=>l.parentId===layer?.parentId),at=siblings.findIndex(l=>l.id===edit.id),other=siblings[at+edit.direction];if(!other)return source
      const items=[...source.layers],a=items.findIndex(l=>l.id===edit.id),b=items.indexOf(other);[items[a],items[b]]=[items[b],items[a]];next={...source,layers:items};break}
    case 'operation':{writable();if(!layer||!edit.mask&&layer.kind!=='raster'||!source.frames.includes(edit.frame))throw new Error('Choose a raster layer and frame.')
      if(edit.operation.kind==='pixels'&&edit.mask)throw new Error('Pixel moves require the image target, not a mask.')
      if(edit.mask&&!layer.mask)throw new Error('Add a layer mask first.')
      const cels=edit.mask?layer.mask!.cels:layer.cels,cel=cels[edit.frame]??{operations:[]},updated={...cels,[edit.frame]:{operations:[...cel.operations,edit.operation]}}
      replace(edit.mask?{mask:{...layer.mask!,cels:updated}}:{cels:updated})
      const op=edit.operation
      if(op.kind!=='image'&&op.clip&&'rings' in op.clip)next={...next,schemaVersion:4}
      else if(source.schemaVersion<3&&(op.kind==='image'||op.kind==='pixels')&&op.matrix)next={...next,schemaVersion:3}
      else if(edit.operation.kind==='pixels'&&source.schemaVersion===1)next={...next,schemaVersion:2}
      break}
    case 'mask':{writable();if(!layer)throw new Error('Select a layer.')
      const mask=layer.mask
      if(edit.action==='add'){replace({mask:{enabled:true,inverted:false,linked:true,feather:0,matrix:[1,0,0,1,0,0],cels:{}}});break}
      if(!mask)throw new Error('Add a mask first.')
      if(edit.action==='remove'){replace({mask:undefined});break}
      if(edit.action==='link'){const matrix=new Matrix2D(...mask.matrix),t=layerTransformMatrix(layer.transform),m=mask.linked?t.multiply(matrix):t.invert().multiply(matrix)
        replace({mask:{...mask,linked:!mask.linked,matrix:[m.a,m.b,m.c,m.d,m.e,m.f]}})}
      else replace({mask:{...mask,[edit.action==='toggle'?'enabled':'inverted']:edit.action==='toggle'?!mask.enabled:!mask.inverted}});break}
    case 'addFrame':{const frame=imageId();if(edit.from&&!source.frames.includes(edit.from))throw new Error('Frame is missing.')
      const copy=(cels:ImageDocumentLayer['cels'])=>edit.from&&cels[edit.from]?{...cels,[frame]:{operations:cels[edit.from].operations.map(op=>({...op,id:imageId(),...(op.kind==='stroke'?{points:op.points.map(p=>({...p}))}:{})}))}}:cels
      next={...source,frames:[...source.frames,frame],layers:source.layers.map(l=>({...l,cels:copy(l.cels),...(l.mask?{mask:{...l.mask,cels:copy(l.mask.cels)}}:{})}))};break}
    case 'removeFrame':{if(source.frames.length===1)throw new Error('Keep at least one frame.');const clean=(cels:ImageDocumentLayer['cels'])=>Object.fromEntries(Object.entries(cels).filter(([id])=>id!==edit.id))
      next={...source,frames:source.frames.filter(id=>id!==edit.id),layers:source.layers.map(l=>({...l,cels:clean(l.cels),...(l.mask?{mask:{...l.mask,cels:clean(l.mask.cels)}}:{})}))};break}
    case 'moveFrame':{const frames=[...source.frames],a=frames.indexOf(edit.id),b=a+edit.direction;if(a<0||b<0||b>=frames.length)return source;[frames[a],frames[b]]=[frames[b],frames[a]];next={...source,frames};break}
    case 'guides':next={...source,editorGuides:makeGuideData(source.editorGuides,edit.guides)};break
    case 'metadata':next={...source,...(edit.name!==undefined?{name:edit.name}:{}),...(edit.fps!==undefined?{fps:edit.fps}:{})};break
  }
  assertImageDocument(next);return next
}
