import { Matrix2D } from '../../geometry/Matrix2D'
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

export const IMAGE_SELECTION_SCALE_LIMITS={min:.01,max:8} as const

/** Rotate clockwise in Y-down document pixels and scale about the rectangle's
 * center. Scale factors are positive, from 0.01 through 8. Conjugate the
 * document-space affine into raster-cel space, including parent transforms.
 * Returns the source edit and document-space preview corners, or null for an
 * identity transform. Source recipes and selection inputs are not mutated. */
export function imagePixelTransformEdit(document:LayeredImageDocument,layerId:string,frame:string,
  selection:ImageSelection,degrees:number,scaleX:number,scaleY:number):{edit:ImageEdit;outline:{x:number;y:number}[];bounds:ImageSelection|null}|null {
  if(![selection.x,selection.y,selection.width,selection.height,degrees,scaleX,scaleY].every(Number.isFinite)
    ||selection.width<=0||selection.height<=0||Math.abs(degrees)>360
    ||![scaleX,scaleY].every(scale=>scale>=IMAGE_SELECTION_SCALE_LIMITS.min&&scale<=IMAGE_SELECTION_SCALE_LIMITS.max)){
    throw new Error('Enter a rotation from −360° to 360° and scales from 1% to 800%.')
  }
  if(!document.layers.some(layer=>layer.id===layerId&&layer.kind==='raster')||!document.frames.includes(frame)){
    throw new Error('Choose a raster layer and frame.')
  }
  const x=selection.x+selection.width/2,y=selection.y+selection.height/2
  const transform=Matrix2D.translation(x,y).rotate(degrees).scale(scaleX,scaleY).translate(-x,-y)
  if(transform.isIdentity())return null
  const layer=imageLayerMatrix(document,layerId),inverse=layer.invert()
  const corners=imageSelectionPoints(selection),outline=corners.map(point=>transform.applyToPoint(point))
  const xs=outline.map(point=>snapPixelEdge(point.x)),ys=outline.map(point=>snapPixelEdge(point.y))
  const bounds=imageSelectionFromDrag({x:Math.min(...xs),y:Math.min(...ys)},
    {x:Math.max(...xs),y:Math.max(...ys)},document.width,document.height)
  return {outline,bounds,edit:{kind:'operation',id:layerId,frame,mask:false,operation:{
    kind:'pixels',id:imageId(),clip:corners.map(point=>inverse.applyToPoint(point)),delta:{x:0,y:0},
    copy:false,matrix:inverse.multiply(transform).multiply(layer).toArray()
  }}}
}

/** Remove floating-point noise at exact pixel edges of right-angle transforms. */
function snapPixelEdge(value:number):number {
  const rounded=Math.round(value)
  return Math.abs(value-rounded)<1e-9?rounded:value
}
