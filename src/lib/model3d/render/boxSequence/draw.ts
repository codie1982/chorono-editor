import type { Layer } from '../../../types'
import type { RenderContext } from '../../../render/RenderContext'
import { renderSurfacePool } from '../../../render/resources/CanvasSurfacePool'
import { sequenceAssets,sequenceElementId,sequenceIndex,type SequenceView } from './manifest'

/** Draw only the sample pinned at this layer time. Color and matte share
 * the output ordinal. Inherited opacity, transform, blend and masks affect
 * only the final draw onto the composition. No async work or cached bitmap. */
export function drawBoxSequence(ctx:RenderContext,layer:Layer,view:SequenceView) {
  const {color,mask,source}=sequenceAssets(view,ctx.scene.assets)
  const index=sequenceIndex(source,layer,ctx.timeMs)
  const image=ctx.assets.get(sequenceElementId(color.id,index))
  const matte=mask && ctx.assets.get(sequenceElementId(mask.id,index))
  if (!image || (mask && !matte)) {
    const missing=!image?color:mask!
    const failure=ctx.assets.media?.snapshot().errors[missing.id]
    if (failure || ctx.assets.finalOutput) throw new Error((!image?'Beauty':'Mask')+' frame '+(index+1)+' unavailable. '+(failure??''))
    return false
  }
  const {width,height}=layer.size!
  // Same-job coverage is already present in RGBA. Squaring it damages edges.
  if (!matte || (mask === color && !view.mask?.invert)) {
    ctx.canvas.drawImage(image,0,0,width,height)
    return true
  }
  const scratch=renderSurfacePool.acquire(color.width!,color.height!)
  try {
    const target=scratch.context
    target.drawImage(image,0,0)
    target.globalCompositeOperation=view.mask?.invert?'destination-out':'destination-in'
    target.drawImage(matte,0,0)
    ctx.canvas.drawImage(scratch.canvas,0,0,width,height)
    return true
  } finally { scratch.release() }
}
