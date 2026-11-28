import type { ImagePixelMove } from './types'
import type { CanvasSurfaceProvider } from '../../render/resources/CanvasSurfacePool'
import { clipImagePolygon } from './renderGeometry'

/** Replay one selected-pixel move/copy/transform in raster-cel local pixels. Capture
 * precedes clear so overlapping areas read the original. Destination uses
 * source-over; transparent holes preserve existing destination pixels. Scratch
 * is bounded to the document canvas and released even on native drawing error.
 * This is pixel content editing; the layer transform/mask is never moved. */
export function renderImagePixelMove(target:CanvasRenderingContext2D,operation:ImagePixelMove,width:number,height:number,surfaces:CanvasSurfaceProvider):void{
  const captured=surfaces.acquire(width,height)
  try{
    const context=captured.context;context.clearRect(0,0,width,height)
    context.save();try{clipImagePolygon(context,operation.clip);context.drawImage(target.canvas,0,0)}finally{context.restore()}
    if(!operation.copy){target.save();try{clipImagePolygon(target,operation.clip);target.clearRect(0,0,width,height)}finally{target.restore()}}
    target.save()
    try{
      target.translate(operation.delta.x,operation.delta.y)
      if(operation.matrix)target.transform(...operation.matrix)
      target.drawImage(captured.canvas,0,0)
    }finally{target.restore()}
  }finally{captured.release()}
}
