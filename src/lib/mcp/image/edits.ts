import { createImageEffect, editImageChannelParams } from '../../asset/imageDocument/f1/effects'
import { imageBrushDabs } from '../../asset/imageDocument/brush'
import type { ImageStroke } from '../../asset/imageDocument/types'
import type { JsonObject } from '../protocol'
import type { ImageDocumentSnapshot } from '../../asset/imageDocument/ImageDocumentStore'
import { imageId, editImageDocument, type ImageEdit } from '../../asset/imageDocument/operations'
import { acquireImageDocumentSources } from '../../asset/imageDocument/output'
import { imageLayerMatrix } from '../../asset/imageDocument/coordinates'
import { sampleRasterRegion } from '../../asset/imageDocument/sampleRasterRegion'
import { imageLassoSelection, imagePixelMoveEdit, imagePixelTransformEdit, imageSelectionClip,
  imageSelectionFromDrag, imageSelectionFromRings } from '../../asset/imageDocument/selection'

/** Sample only the selected cel. Convert connected pixel edges back to canvas
 * coordinates before the editor maps the clip to a layer or its unlinked mask. */
async function select(snapshot: ImageDocumentSnapshot, id: string, frame: string, input: JsonObject, signal?: AbortSignal) {
  const {document,assets} = snapshot
  const {width,height} = document
  if (input.lasso) return imageLassoSelection(input.lasso,width,height)
  if (input.start) return imageSelectionFromDrag(input.start,input.end,width,height)
  const sources = await acquireImageDocumentSources(document,assets,signal)
  try {
    const path = sampleRasterRegion(document,id,frame,input.seed,input.tolerance,sources.images)
    const matrix = imageLayerMatrix(document,id)
    return path && imageSelectionFromRings(path.rings.map(ring => ring.map(p => matrix.applyToPoint(p))),width,height)
  } finally { sources.release() }
}

/** Convert one schema-validated request into an immutable native recipe.
 * A missing selection means full fill only. An empty selection always fails. */
export async function proposedEdit(snapshot: ImageDocumentSnapshot, input: JsonObject, signal?: AbortSignal) {
  const {document} = snapshot
  const {layerId:id,kind,frameId:frame=document.frames[0]} = input
  if (id && !document.layers.some(layer => layer.id===id)) throw new Error('Unknown image layer.')
  if (!document.frames.includes(frame) || (input.from && !document.frames.includes(input.from))) throw new Error('Unknown image frame.')
  let edit: ImageEdit | null | undefined
  signal?.throwIfAborted()
  if (kind==='copyCel'||kind==='moveCel') edit={kind,id,from:input.from,frame,replace:input.replace}
  else if(kind==='moveFrame') edit={kind,id:frame,direction:input.direction}
  else if(kind==='removeFrame') edit={kind,id:frame}
  else if(kind==='setFrameDuration') edit={kind,frame,ticks:input.ticks}
  else if(kind==='setFps') edit={kind:'metadata',fps:input.fps}
  else if (['levels','gainOffsetGamma','exposure','hsl'].includes(kind)) {
    if (document.schemaVersion!==5) throw Error('Upgrade to the float image profile in Image Editor first.')
    const effects=document.layers.find(item=>item.id===id)?.effects??[]
    const effect=input.effectId ? effects.find(item=>item.id===input.effectId) : createImageEffect(input.kind,imageId())
    if (!effect || effect.operator!==kind) throw Error('Unknown color effect for this layer.')
    const updated = kind==='levels'||kind==='gainOffsetGamma'
      ? editImageChannelParams(effect,input.channel??0,input.params) : {...effect,params:{...effect.params,...input.params}}
    const result={...updated,enabled:input.enabled??effect.enabled,amount:input.amount??effect.amount}
    edit={kind:'patchLayer',id,patch:{effects:input.effectId ? effects.map(item=>item===effect?result:item) : [...effects,result]}}
  } else if (['fill','movePixels','transformPixels','stroke','flood'].includes(kind)) {
    const selection = input.selection && await select(snapshot,id,frame,input.selection,signal)
    if (input.selection && !selection) throw new Error('Empty image selection.')
    if (kind==='stroke') {
      const inverse=imageLayerMatrix(document,id,input.mask).invert()
      const operation:ImageStroke={kind:'stroke',id:imageId(),mode:input.erase?'erase':'paint',color:input.color,
        size:input.size,opacity:input.opacity??1,flow:input.flow??1,hardness:input.hardness??1,
        points:input.points.map((p:JsonObject)=>({...inverse.applyToPoint({x:p.x,y:p.y}),pressure:p.pressure??1})),
        clip:selection && imageSelectionClip(selection,inverse)}
      imageBrushDabs(operation,()=>signal?.throwIfAborted())
      edit={kind:'operation',id,frame,mask:!!input.mask,operation}
    } else if (kind==='flood') {
      const sources=await acquireImageDocumentSources(document,snapshot.assets,signal)
      try {
        const clip=sampleRasterRegion(document,id,frame,input.seed,input.tolerance,sources.images,selection)
        if (!clip) throw Error('Flood seed is outside the selected pixels.')
        edit={kind:'operation',id,frame,mask:false,operation:{kind:'fill',id:imageId(),clip,
          mode:input.erase?'erase':'paint',color:input.color,opacity:input.opacity??1}}
      } finally { sources.release() }
    } else if (kind==='fill') {
      const clip = selection && imageSelectionClip(selection,imageLayerMatrix(document,id,input.mask).invert())
      edit = {kind:'operation',id,frame,mask:!!input.mask,operation:{kind:'fill',id:imageId(),
        mode:input.erase?'erase':'paint',color:input.color,opacity:input.opacity??1,clip}}
    } else if (kind==='movePixels') edit = imagePixelMoveEdit(document,id,frame,selection,input.delta,input.copy)
    else edit = imagePixelTransformEdit(document,id,frame,selection,input.degrees,input.scaleX,input.scaleY)?.edit
  } else {
    if (input.parentId && !document.layers.some(l=>l.id===input.parentId && l.kind==='group' && !l.locked))
      throw new Error('Select an unlocked image group.')
    edit = {...input,id} as ImageEdit
  }
  if (!edit) throw new Error('No pixel change.')
  signal?.throwIfAborted()
  const next = editImageDocument(document,edit)
  if (next===document) throw new Error('No change to this layer.')
  return next
}
