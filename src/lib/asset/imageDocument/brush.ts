import type { ImageStroke,ImagePoint } from './types'
/** Uniform canvas-pixel dabs across a polyline, carrying spacing across event
 * boundaries. Pressure scales radius; sample count is bounded before emission.
 * No source mutation, DOM or random inputs; mouse pressure is supplied as 1. */
export function imageBrushDabs(stroke:ImageStroke,emit:(point:ImagePoint)=>void):void {
  const spacing=Math.max(.5,stroke.size*.15);let carry=0,count=0
  const push=(point:ImagePoint)=>{if(++count>100000)throw new RangeError('Stroke replay exceeds 100,000 brush samples.');emit(point)}
  push(stroke.points[0])
  for(let i=1;i<stroke.points.length;i++){
    const a=stroke.points[i-1],b=stroke.points[i],length=Math.hypot(b.x-a.x,b.y-a.y);if(!length)continue
    for(let distance=spacing-carry;distance<=length;distance+=spacing){const t=distance/length;push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,pressure:a.pressure+(b.pressure-a.pressure)*t})}
    carry=(carry+length)%spacing
  }
  if(carry>spacing*.25)push(stroke.points[stroke.points.length-1])
}
