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
  if (!document.frames.includes(input.from ?? frame)) throw new Error('Unknown image frame.')
  let edit: ImageEdit | null | undefined
  if (kind==='fill' || kind==='movePixels' || kind==='transformPixels') {
    const selection = input.selection && await select(snapshot,id,frame,input.selection,signal)
    if (input.selection && !selection) throw new Error('Empty image selection.')
    if (kind==='fill') {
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
  const next = editImageDocument(document,edit)
  if (next===document) throw new Error('No change to this layer.')
  return next
}
