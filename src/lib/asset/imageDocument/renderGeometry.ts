import type { ImageClip } from './types'
import { isImageCoverageRef } from './sourceReferences'

/** Clip in the current canvas coordinate space. Compound subpaths retain
 * holes under even-odd parity. The caller owns save/restore. */
export function clipImageRegion(ctx:CanvasRenderingContext2D,clip?:ImageClip):void {
  if(!clip)return
  if(isImageCoverageRef(clip))throw new Error('Alpha coverage requires the float image renderer.')
  const compound='rings' in clip
  ctx.beginPath()
  for(const ring of compound?clip.rings:[clip]){
    ring.forEach((point,index)=>index?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y))
    ctx.closePath()
  }
  ctx.clip(compound?'evenodd':'nonzero')
}
