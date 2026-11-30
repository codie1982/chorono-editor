import type {ChronoScene} from '../../types'
import type {OverrideMap} from '../../evaluator'
import type {ParamValueMap} from '../../runtime/paramResolver'
import {outputBlobBase64,type OutputScope} from '../../export/resources'
import {LIMITS} from '../protocol'
import {renderRasterFrame} from '../../export/raster/renderRasterFrame'
import type { FinalRenderProfile } from '../../export/raster/RasterTarget'

/** Use the same raster pipeline with a borrowed live pose and view background.
 * Dimension rejection precedes DOM/native backing creation. toBlob is awaited
 * through real completion; cancellation cannot free its input canvas early.
 * The output scope retains only the base64 result after encoding/conversion.
 * Sampling and rendering capabilities remain the existing preview contract. */
export async function previewOutput(scene:ChronoScene,timeMs:number,width:number,frame:{overrides:OverrideMap;paramValues:ParamValueMap},scope:OutputScope,signal?:AbortSignal,profile?:FinalRenderProfile){
  const height=Math.max(1,Math.round(width*scene.composition.height/scene.composition.width))
  if(!Number.isSafeInteger(width)||width<1||width*height>LIMITS.previewPixels)throw new RangeError('Preview pixel limit exceeded; use a smaller width')
  if(scene.composition.width*scene.composition.height>16_777_216)throw new RangeError('Composition is too large for preview')
  const temporary=scope.child()
  try{
    const rendered=await renderRasterFrame(scene,{format:'png',timeMs,paramValues:frame.paramValues,profile},temporary,signal,undefined,{
      output:profile!==undefined, target:{width,height}, overrides:frame.overrides, maxEncodedBytes:24*1024**2,
    })
    const data=await outputBlobBase64(scope,rendered.blob,24*1024**2,signal)
    return {mimeType:'image/png',data:data.value,width,height,timeMs}
  }finally{temporary.dispose()}
}
