import type { ChronoScene,Layer } from '../../types'
import { surfaceInkStamps } from '../../animation/surfaceInk2d'
import { renderSurfacePool,type CanvasSurfaceProvider } from '../resources/CanvasSurfacePool'

/** Paint the actual alpha coverage field in receiver-local px. Caller owns
 * clear/transform/clipping; color is white. Repeated rendering rebuilds the
 * same mask and cannot accumulate another stationary-foot stamp. */
export function drawSurfaceInkMask(ctx:CanvasRenderingContext2D,scene:ChronoScene,layer:Layer,timeMs:number):void{
  const ink=layer.surfaceInk2d;if(!ink)return
  for(const stamp of surfaceInkStamps(scene,layer,timeMs)){
    ctx.save();try{
      ctx.translate(stamp.x,stamp.y);ctx.rotate(stamp.rotationDeg*Math.PI/180);ctx.globalAlpha=stamp.alpha;ctx.fillStyle='#fff';ctx.globalCompositeOperation='source-over'
      ctx.beginPath()
      if(ink.shape==='ellipse')ctx.ellipse(0,0,ink.widthPx/2,ink.heightPx/2,0,0,Math.PI*2)
      else{ctx.ellipse(-ink.widthPx*.22,0,ink.widthPx*.28,ink.heightPx*.44,0,0,Math.PI*2);ctx.moveTo(ink.widthPx*.51,0);ctx.ellipse(ink.widthPx*.19,0,ink.widthPx*.32,ink.heightPx*.5,0,0,Math.PI*2)}
      ctx.fill()
    }finally{ctx.restore()}
  }
}
/** Apply coverage/material color inside an ALREADY ISOLATED receiver surface.
 * The shared surface pool owns one transient mask. White alpha coverage is
 * tinted in-place then source-atop mixed, preserving the receiver's alpha and
 * leaving other layers/shared image assets untouched. Effects/masks run later.
 * The mask inherits the region/backing transform, including nonuniform scale. */
export function compositeSurfaceInk(ctx:CanvasRenderingContext2D,scene:ChronoScene,layer:Layer,timeMs:number,surfaces:CanvasSurfaceProvider=renderSurfacePool):void{
  const ink=layer.surfaceInk2d;if(!ink?.enabled||!ink.strength)return
  const mask=surfaces.acquire(ctx.canvas.width,ctx.canvas.height)
  try{
    const c=mask.context;c.clearRect(0,0,mask.canvas.width,mask.canvas.height);c.setTransform(ctx.getTransform());drawSurfaceInkMask(c,scene,layer,timeMs)
    c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='source-in';c.fillStyle=ink.color;c.fillRect(0,0,mask.canvas.width,mask.canvas.height)
    ctx.save();try{ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-atop';ctx.drawImage(mask.canvas,0,0)}finally{ctx.restore()}
  }finally{mask.release()}
}
