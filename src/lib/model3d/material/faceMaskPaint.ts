import { accumulateImageStrokeCoverage } from '../../asset/imageDocument/brush'
import { connectedImageCoverage } from '../../asset/imageDocument/connectedPixels'
import type { ImageStroke } from '../../asset/imageDocument/types'
import { packFaceMask } from './toonFace'

/** Binary top-left UV0 mask. Four texels share each hex digit. */
export function faceTexel(mask:string, index:number) {
  return !!(parseInt(mask[index>>2],16) & (8>>(index%4)))
}

/** Rasterize one Image Editor stroke, then threshold once. Optional island
 * locking follows four-connected white face texels under the initial dab.
 * Reject a background seed and bound work before publishing a new snapshot. */
export function paintFaceMask(size:number,mask:string,stroke:ImageStroke,face?:string) {
  if (!stroke.points.length || mask.length*4!==size*size || (face && face.length!==mask.length))
    throw Error('Invalid UV mask or stroke.')
  const ink=new Float32Array(size*size)
  accumulateImageStrokeCoverage(ink,size,size,stroke,{maxPixelSamples:8*1024**2})
  if(face){
    const rgba=new Uint8ClampedArray(size*size*4)
    const seed={x:Math.floor(stroke.points[0].x),y:Math.floor(stroke.points[0].y)}
    if(!faceTexel(face,seed.y*size+seed.x)) throw Error('Start the stroke inside a white face island.')
    for(let i=0;i<ink.length;i++)if(faceTexel(face,i))rgba[4*i+3]=255
    const allowed=connectedImageCoverage(rgba,size,size,seed,0,0,4).values
    for(let i=0;i<ink.length;i++) ink[i]*=allowed[i]
  }
  return packFaceMask(size,(x,y)=>{
    const i=y*size+x
    return ink[i]*stroke.opacity>=.5 ? stroke.mode==='paint' : faceTexel(mask,i)
  })
}
