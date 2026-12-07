import { Matrix2D } from '../../geometry/Matrix2D'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { ringContains } from '../../geometry/planar/contours'
import type { ImageClip,ImageClipPath,LayeredImageDocument } from './types'
import type { ImageEdit } from './operations'
import { imageId } from './operations'
import { imageLayerMatrix } from './coordinates'
import { imageCoverageBounds, rasterImageCoverage, sampleImageCoverage, type ImageCoverage } from './f1/coverage'

/** Pixel bounds in document space. An optional compound path carries the
 * actual selected shape for clipping, hit tests and edit commands. */
export interface ImageSelection { x:number;y:number;width:number;height:number;path?:ImageClipPath;coverage?:ImageCoverage }

/** Promote native scalar coverage to a selection without conflating an empty
 * explicit selection with no active selection. The coverage remains borrowed. */
export function imageSelectionFromCoverage(coverage: ImageCoverage): ImageSelection {
  return { ...imageCoverageBounds(coverage), coverage }
}

/** Borrow an existing scalar selection or rasterize the legacy outline on the
 * document grid. Hard legacy rectangles are aligned with pixel edges. */
export function imageSelectionCoverage(selection: ImageSelection, width: number, height: number, pixelExact = false): ImageCoverage {
  return selection.coverage ?? rasterImageCoverage(width, height, selection.path
    ? { kind: 'rings', rings: selection.path.rings }
    : { kind: 'rect', start: selection, end: { x: selection.x + selection.width, y: selection.y + selection.height } }, pixelExact)
}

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

/** Find the visible, outward-rounded bounds of a document-space path. Rings
 * keep their full geometry and are clipped by the caller's raster surface. */
export function imageSelectionFromRings(rings:ImageClipPath['rings'],width:number,height:number):ImageSelection|null {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const ring of rings)for(const point of ring){
    left=Math.min(left,point.x);right=Math.max(right,point.x)
    top=Math.min(top,point.y);bottom=Math.max(bottom,point.y)
  }
  if(!Number.isFinite(left))return null
  const bounds=imageSelectionFromDrag({x:snapPixelEdge(left),y:snapPixelEdge(top)},
    {x:snapPixelEdge(right),y:snapPixelEdge(bottom)},width,height)
  return bounds?{...bounds,path:{rings}}:null
}

/** Close freehand samples with even-odd coverage. A single point or a
 * collinear drag does not select any pixels. */
export function imageLassoSelection(points:readonly Vec2[],width:number,height:number):ImageSelection|null {
  if(points.length<3)return null
  const [origin,second]=points
  const dx=second.x-origin.x,dy=second.y-origin.y
  if(points.every(point=>Math.abs(dx*(point.y-origin.y)-dy*(point.x-origin.x))<1e-9))return null
  return imageSelectionFromRings([points],width,height)
}

/** Map the entire document selection into a paint, mask or cel coordinate
 * space, preserving the legacy rectangle form and compound path parity. */
export function imageSelectionClip(selection:ImageSelection,matrix:Matrix2D):ImageClipPath|readonly Vec2[] {
  return selection.path?{rings:selection.path.rings.map(ring=>ring.map(point=>matrix.applyToPoint(point)))}
    :imageSelectionPoints(selection).map(point=>matrix.applyToPoint(point))
}

/** Hit test a closed selection using the same ray parity as 2D Lasso. */
export function imageSelectionContains(selection:ImageSelection,point:Vec2):boolean {
  const {x,y,width,height,path}=selection
  if(point.x<x||point.x>x+width||point.y<y||point.y>y+height)return false
  if(selection.coverage)return sampleImageCoverage(selection.coverage,point.x,point.y)>0
  return !path||path.rings.reduce((inside,ring)=>inside!==ringContains(ring,point),false)
}

/** Move temporary selection geometry by the same rounded document-pixel
 * delta as the cel edit. The selection may extend beyond the document. */
export function translateImageSelection(selection:ImageSelection,delta:Vec2):ImageSelection {
  const x=Math.round(delta.x),y=Math.round(delta.y)
  const path=selection.path&&{rings:selection.path.rings.map(ring=>ring.map(point=>({x:point.x+x,y:point.y+y})))}
  return {...selection,x:selection.x+x,y:selection.y+y,path}
}

/** Build one source command for selected raster pixels. Translation is rounded
 * to document pixels, then mapped through the complete parent/layer affine.
 * Replay captures before clearing, so overlapping source/destination is safe.
 * Masks and group composites are separate targets and explicitly unsupported.
 * A zero translation returns null; invalid inputs fail before source changes. */
export function imagePixelMoveEdit(document:LayeredImageDocument,layerId:string,frame:string,selection:ImageSelection,delta:{x:number;y:number},copy=false,clip?:ImageClip):ImageEdit|null{
  if(![selection.x,selection.y,selection.width,selection.height,delta.x,delta.y].every(Number.isFinite)||selection.width<=0||selection.height<=0)throw new Error('Select a nonempty region with a finite translation.')
  const layer=document.layers.find(l=>l.id===layerId)
  if(!layer||layer.kind!=='raster')throw new Error('Choose a raster image layer to move pixels.')
  const offset={x:Math.round(delta.x),y:Math.round(delta.y)}
  if(!offset.x&&!offset.y)return null
  const inverse=imageLayerMatrix(document,layerId).invert()
  return {kind:'operation',id:layerId,frame,mask:false,operation:{kind:'pixels',id:imageId(),clip:clip??imageSelectionClip(selection,inverse),delta:inverse.applyToVector(offset),copy}}
}

export const IMAGE_SELECTION_SCALE_LIMITS={min:.01,max:8} as const

/** Rotate clockwise in Y-down document pixels and scale about the rectangle's
 * center of the selection bounds. Scale factors are positive, from 0.01 through 8. Conjugate the
 * document-space affine into raster-cel space, including parent transforms.
 * Returns the source edit and document-space preview rings, or null for an
 * identity transform. Source recipes and selection inputs are not mutated. */
export function imagePixelTransformEdit(document:LayeredImageDocument,layerId:string,frame:string,
  selection:ImageSelection,degrees:number,scaleX:number,scaleY:number,clip?:ImageClip):{edit:ImageEdit;outline:ImageClipPath['rings'];bounds:ImageSelection|null;transform:Matrix2D}|null {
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
  const rings=selection.path?.rings??[imageSelectionPoints(selection)]
  const outline=rings.map(ring=>ring.map(point=>transform.applyToPoint(point)))
  const visible=imageSelectionFromRings(outline,document.width,document.height)
  const bounds=visible&&{...visible,path:selection.path?visible.path:undefined}
  return {outline,bounds,transform,edit:{kind:'operation',id:layerId,frame,mask:false,operation:{
    kind:'pixels',id:imageId(),clip:clip??imageSelectionClip(selection,inverse),delta:{x:0,y:0},
    copy:false,matrix:inverse.multiply(transform).multiply(layer).toArray()
  }}}
}

/** Remove floating-point noise at exact pixel edges of right-angle transforms. */
function snapPixelEdge(value:number):number {
  const rounded=Math.round(value)
  return Math.abs(value-rounded)<1e-9?rounded:value
}
