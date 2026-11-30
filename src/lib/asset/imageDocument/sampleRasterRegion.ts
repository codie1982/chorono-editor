import type { Vec2 } from '../../geometry/CoordinateSystem'
import { renderSurfacePool } from '../../render/resources/CanvasSurfacePool'
import { editorResourceBudget } from '../../resources/budget'
import { connectedPixelRings } from './connectedPixels'
import { imageLayerMatrix } from './coordinates'
import { ImageDocumentRenderer } from './ImageDocumentRenderer'
import { clipImageRegion } from './renderGeometry'
import { imageSelectionClip,type ImageSelection } from './selection'
import type { ImageClipPath,LayeredImageDocument } from './types'

/** Read an active raster cel at native layer resolution and obtain a connected
 * region in layer-local pixel edges. The seed and optional selection are in
 * document pixels. The selection supplies a binary barrier to Flood Fill.
 * Opacity, masks, other layers and onion skin do not alter sampled RGBA.
 * Canvas leases and readback/queue estimates are released synchronously. */
export function sampleRasterRegion(document:LayeredImageDocument,layerId:string,frame:string,
  seed:Vec2,tolerance:number,images:ReadonlyMap<string,CanvasImageSource>,selection?:ImageSelection|null):ImageClipPath|null {
  const {width,height}=document,inverse=imageLayerMatrix(document,layerId).invert()
  const local=inverse.applyToPoint(seed),pixel={x:Math.floor(local.x),y:Math.floor(local.y)}
  if(pixel.x<0||pixel.y<0||pixel.x>=width||pixel.y>=height)return null
  const ticket=editorResourceBudget.reserve('scratch',width*height*(selection?13:9))
  if(!ticket)throw new RangeError('The pixel region exceeds the available scratch budget.')
  try{
    const surface=renderSurfacePool.acquire(width,height)
    try{
      const {context}=surface
      new ImageDocumentRenderer().renderRasterCel(context,document,layerId,frame,images)
      const rgba=context.getImageData(0,0,width,height).data
      let coverage:Uint8ClampedArray|undefined
      if(selection){
        context.clearRect(0,0,width,height)
        context.save()
        try{
          clipImageRegion(context,imageSelectionClip(selection,inverse))
          context.fillStyle='#ffffff'
          context.fillRect(0,0,width,height)
        }finally{context.restore()}
        coverage=context.getImageData(0,0,width,height).data
      }
      const rings=connectedPixelRings(rgba,width,height,pixel,tolerance,coverage)
      return rings.length?{rings}:null
    }finally{surface.release()}
  }finally{ticket.release()}
}
