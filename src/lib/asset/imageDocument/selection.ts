import type { LayeredImageDocument } from './types'
import type { ImageEdit } from './operations'
import { imageId } from './operations'
import { imageLayerMatrix } from './coordinates'

export interface ImageSelection { x:number;y:number;width:number;height:number }

/** Clamp a drag rectangle to document pixel edges, rounding outward. A click
 * without area clears the selection. Coordinates are document px, Y down;
 * neither the document nor input points are mutated. */
export function imageSelectionFromDrag(start:{x:number;y:number},end:{x:number;y:number},width:number,height:number):ImageSelection|null{
  const left=Math.max(0,Math.floor(Math.min(start.x,end.x))),top=Math.max(0,Math.floor(Math.min(start.y,end.y)))
  const right=Math.min(width,Math.ceil(Math.max(start.x,end.x))),bottom=Math.min(height,Math.ceil(Math.max(start.y,end.y)))
  return right>left&&bottom>top&&start.x!==end.x&&start.y!==end.y?{x:left,y:top,width:right-left,height:bottom-top}:null
}

/** Document-pixel rectangle corners in perimeter order, usable for paint clips
 * or affine conversion to a rotated/nonuniformly scaled layer's local space. */
export function imageSelectionPoints(r:ImageSelection){return [{x:r.x,y:r.y},{x:r.x+r.width,y:r.y},{x:r.x+r.width,y:r.y+r.height},{x:r.x,y:r.y+r.height}]}

/** Build one source command for selected raster pixels. Translation is rounded
 * to document pixels, then mapped through the complete parent/layer affine.
 * Replay captures before clearing, so overlapping source/destination is safe.
 * Masks and group composites are separate targets and explicitly unsupported.
 * A zero translation returns null; invalid inputs fail before source changes. */
export function imagePixelMoveEdit(document:LayeredImageDocument,layerId:string,frame:string,selection:ImageSelection,delta:{x:number;y:number},copy=false):ImageEdit|null{
  if(![selection.x,selection.y,selection.width,selection.height,delta.x,delta.y].every(Number.isFinite)||selection.width<=0||selection.height<=0)throw new Error('Select a nonempty rectangle with a finite translation.')
  const layer=document.layers.find(l=>l.id===layerId)
  if(!layer||layer.kind!=='raster')throw new Error('Choose a raster image layer to move pixels.')
  const offset={x:Math.round(delta.x),y:Math.round(delta.y)}
  if(!offset.x&&!offset.y)return null
  const inverse=imageLayerMatrix(document,layerId).invert()
  return {kind:'operation',id:layerId,frame,mask:false,operation:{kind:'pixels',id:imageId(),clip:imageSelectionPoints(selection).map(p=>inverse.applyToPoint(p)),delta:inverse.applyToVector(offset),copy}}
}
