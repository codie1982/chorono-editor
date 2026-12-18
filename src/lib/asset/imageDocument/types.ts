import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { SceneGuideData } from '../../geometry/guides/SceneGuide'
import type { Transform } from '../../types/core'
import type { ImageBlendMode, ImageBlendSpace } from './f1/blend'
import type { ImageEffect } from './f1/effects'
/** Image-document source uses canvas pixels, Y down; UV adapters remain separate.
 * Only recipes/asset IDs are serialized. No decoded pixels, DOM or GPU handles. */
export interface ImagePoint { x:number; y:number; pressure:number }
export const IMAGE_CLIP_VERTEX_LIMIT=32768

/** v4 compound raster-local path, drawn using even-odd parity. Earlier source
 * stores the four corners of a single rectangle as a point array. */
export interface ImageClipPath { readonly rings:readonly (readonly Vec2[])[] }
export type ImageClip=readonly Vec2[]|ImageClipPath|ImageCoverageRef
export interface ImageFill { kind:'fill';id:string;mode:'paint'|'erase';color:string;opacity:number;clip?:ImageClip }
export interface ImageStroke {
  kind:'stroke'; id:string; mode:'paint'|'erase'; color:string; size:number; opacity:number; flow:number; hardness:number; clip?:ImageClip; points:readonly ImagePoint[]
}
/** v3 optional Canvas2D affine maps image pixels to raster-cel local pixels. */
export type ImageAffine = readonly [number,number,number,number,number,number]
/** Immutable R8 alpha PNG. Matrix maps local pixel centers into snapshot
 * coordinates before the crop origin is subtracted. Outside the crop is zero. */
export interface ImageCoverageRef {
  readonly kind:'coverage'
  readonly assetId:string
  readonly x:number
  readonly y:number
  readonly width:number
  readonly height:number
  readonly matrix?:ImageAffine
}
export interface ImagePlacement { kind:'image'; id:string; assetId:string; width:number; height:number; matrix?:ImageAffine }
/** v2 raster-cel operation: snapshot the source-local polygon at this replay
 * position, optionally clear it, then composite that snapshot. In v3 the
 * optional local affine applies before the local translation delta.
 * Layer transforms/masks are unchanged; no dense pixels enter source history. */
export interface ImagePixelMove { kind:'pixels';id:string;clip:ImageClip;delta:{x:number;y:number};copy:boolean;matrix?:ImageAffine }
export type ImageOperation = ImageStroke | ImagePlacement | ImageFill | ImagePixelMove
export interface ImageCel { operations:readonly ImageOperation[] }
export interface ImageMask {
  enabled:boolean; inverted:boolean; linked:boolean; feather:number
  /** Six-number affine in layer local (linked) or parent space (unlinked). */
  matrix:readonly [number,number,number,number,number,number]
  cels:Readonly<Record<string,ImageCel>>
  scope?:'all'|'frame'
  density?:number
  base?:ImageCoverageRef
  frameBases?:Readonly<Record<string,ImageCoverageRef>>
  allCel?:ImageCel
}
export interface ImageDocumentLayer {
  id:string; name:string; kind:'raster'|'group'; parentId?:string
  visible:boolean; locked:boolean; opacity:number; blend:'source-over'|ImageBlendMode
  fill?:number
  blendSpace?:ImageBlendSpace
  dissolveSeed?:number
  effects?:readonly ImageEffect[]
  transform:Transform; cels:Readonly<Record<string,ImageCel>>; mask?:ImageMask
}
export interface LayeredImageDocument {
  schemaVersion:1|2|3|4|5; id:string; name:string; width:number; height:number; fps:number
  blendSpace?:ImageBlendSpace
  /** Sparse held durations in FPS ticks, keyed by source frame ID. */
  frameHolds?:Readonly<Record<string,number>>
  /** Stable ordered frame IDs. Every frame shares canvas size and registration. */
  frames:readonly string[]; layers:readonly ImageDocumentLayer[]
  /** Editor-only lines at integer document-pixel edges, shared by all frames. */
  editorGuides?:SceneGuideData
}
export interface ImageDocumentPackage { format:'chorono-image'; version:1; document:LayeredImageDocument; assets:import('../../types').Asset[] }
