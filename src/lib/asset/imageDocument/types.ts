import type { Transform } from '../../types/core'
/** Image-document source uses canvas pixels, Y down; UV adapters remain separate.
 * Only recipes/asset IDs are serialized. No decoded pixels, DOM or GPU handles. */
export interface ImagePoint { x:number; y:number; pressure:number }
export interface ImageFill { kind:'fill';id:string;mode:'paint'|'erase';color:string;opacity:number;clip?:readonly {x:number;y:number}[] }
export interface ImageStroke {
  kind:'stroke'; id:string; mode:'paint'|'erase'; color:string; size:number; opacity:number; flow:number; hardness:number; clip?:readonly {x:number;y:number}[]; points:readonly ImagePoint[]
}
/** v3 optional Canvas2D affine maps image pixels to raster-cel local pixels. */
export type ImageAffine = readonly [number,number,number,number,number,number]
export interface ImagePlacement { kind:'image'; id:string; assetId:string; width:number; height:number; matrix?:ImageAffine }
/** v2 raster-cel operation: snapshot the source-local polygon at this replay
 * position, optionally clear it, then composite that snapshot. In v3 the
 * optional local affine applies before the local translation delta.
 * Layer transforms/masks are unchanged; no dense pixels enter source history. */
export interface ImagePixelMove { kind:'pixels';id:string;clip:readonly {x:number;y:number}[];delta:{x:number;y:number};copy:boolean;matrix?:ImageAffine }
export type ImageOperation = ImageStroke | ImagePlacement | ImageFill | ImagePixelMove
export interface ImageCel { operations:readonly ImageOperation[] }
export interface ImageMask {
  enabled:boolean; inverted:boolean; linked:boolean; feather:number
  /** Six-number affine in layer local (linked) or parent space (unlinked). */
  matrix:readonly [number,number,number,number,number,number]
  cels:Readonly<Record<string,ImageCel>>
}
export interface ImageDocumentLayer {
  id:string; name:string; kind:'raster'|'group'; parentId?:string
  visible:boolean; locked:boolean; opacity:number; blend:'source-over'|'multiply'|'screen'
  transform:Transform; cels:Readonly<Record<string,ImageCel>>; mask?:ImageMask
}
export interface LayeredImageDocument {
  schemaVersion:1|2|3; id:string; name:string; width:number; height:number; fps:number
  /** Stable ordered frame IDs; every frame shares canvas size and registration. */
  frames:readonly string[]; layers:readonly ImageDocumentLayer[]
}
export interface ImageDocumentPackage { format:'chorono-image'; version:1; document:LayeredImageDocument; assets:import('../../types').Asset[] }
