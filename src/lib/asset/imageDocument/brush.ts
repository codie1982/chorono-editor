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

interface StrokeCoverageOptions {
  samplesPerAxis?:1|4
  onDab?:()=>void
  maxPixelSamples?:number
}

/** Accumulate uniform pressure-aware dabs in the caller's zeroed Float32
 * scalar plane. Coordinates are layer-local px, with optional fixed 4×4
 * coverage samples. Dab flow is source-over; the caller applies opacity and
 * any selection once to the result. Limits or cancellation throw before the
 * caller publishes the temporary plane. */
export function accumulateImageStrokeCoverage(ink:Float32Array,width:number,height:number,stroke:ImageStroke,
  {samplesPerAxis=1,onDab,maxPixelSamples}:StrokeCoverageOptions={}):void {
  const area=samplesPerAxis**2
  let work=0
  imageBrushDabs(stroke,dab=>{
    onDab?.()
    const radius=Math.max(.05,stroke.size*dab.pressure/2),inner=radius*stroke.hardness
    const left=Math.max(0,Math.floor(dab.x-radius)),right=Math.min(width,Math.ceil(dab.x+radius))
    const top=Math.max(0,Math.floor(dab.y-radius)),bottom=Math.min(height,Math.ceil(dab.y+radius))
    if(maxPixelSamples!==undefined){
      work+=Math.max(0,right-left)*Math.max(0,bottom-top)*area
      if(work>maxPixelSamples)throw new RangeError('Image stroke exceeds the coverage sample budget.')
    }
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      let coverage=0
      for(let sy=0;sy<samplesPerAxis;sy++)for(let sx=0;sx<samplesPerAxis;sx++){
        const distance=Math.hypot(x+(sx+.5)/samplesPerAxis-dab.x,y+(sy+.5)/samplesPerAxis-dab.y)
        if(distance<=radius)coverage+=distance<=inner?1:(radius-distance)/(radius-inner)
      }
      const i=y*width+x
      ink[i]+=(1-ink[i])*coverage/area*stroke.flow
    }
  })
}
