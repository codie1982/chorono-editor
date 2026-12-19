// ── SequenceExportEngine ──────────────────────────────────────────────────────
//
// BL-83 — renders a frame range to an image sequence and packages it as a ZIP.
// Reuses RasterExportEngine per frame (BL-80) so each frame matches the editor,
// then stores them with ZipWriter (no extra dependency). Useful for compositing
// pipelines (After Effects / DaVinci / Nuke) that ingest numbered frames.

import { assetSourcePool } from '../../asset/sources'
import { VisualMediaSession } from '../../render/media/VisualMediaSession'
import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import type { RasterExportOptions } from '../raster/RasterExportEngine'
import {renderRasterFrame,withRasterSurface} from '../raster/renderRasterFrame'
import {editorOutputResources,type OutputResources,type OutputScope} from '../resources'
import type {ResourceLease} from '../../resources/residency'
import { RASTER_EXTENSION } from '../raster/ImageEncoders'
import { SequenceFrameBuffer, type FrameReceipt } from './SequenceFrameBuffer'
import { ZipWriter } from './ZipWriter'
import { resolveSequenceFramePlan, sequenceFrameTimeMs, type SequenceFramePlan, type SequenceFrameRange } from './SequenceFramePlan'

export interface SequenceExportOptions extends SequenceFrameRange, Omit<RasterExportOptions,'timeMs'> {
  /** Frames per second to sample the timeline at. Default = composition.frameRate. */
  fps?: number
  /**
   * Frame filename pattern. `#` runs are replaced by the zero-padded frame
   * index (1-based). Default 'frame_####'. The extension is appended
   * automatically from the format.
   */
  pattern?: string
  onDelivered?: FrameReceipt
}

export interface SequenceExportResult {
  blob: Blob
  filename: string
  frameCount: number
  warnings: string[]
}

export type SequenceProgress = (frame: number, total: number) => void

/** Replace the first run of '#' with a zero-padded number; ensure min width. */
function formatFrameName(pattern: string, index: number, minPad: number): string {
  const match = pattern.match(/#+/)
  const pad = Math.max(minPad, match ? match[0].length : 0)
  const numStr = String(index).padStart(pad, '0')
  return match ? pattern.replace(/#+/, numStr) : `${pattern}${numStr}`
}

/** Acquire a bounded sequence result. One outer output job owns all frames,
 * source/media pins and ZIP construction. Release the result after final use.
 * Raw legacy exportSequence remains a caller-owned compatibility handoff.
 */
export function acquireSequence(scene:ChronoScene,_assets:AssetElementMap,opts:SequenceExportOptions,
  execution:{signal?:AbortSignal;resources?:OutputResources;maxArchiveBytes?:number}={},onProgress?:SequenceProgress):Promise<ResourceLease<SequenceExportResult>>{
  return assetSourcePool.withAssets(scene.assets,()=>
    (execution.resources??editorOutputResources).run((scope,signal)=>renderSequenceOutput(scene,opts,scope,signal,onProgress,execution.maxArchiveBytes),execution))
}

/**
 * Render an already validated plan on one continuous media clock. A sink
 * borrows only the current frame and its child scope. Await the sink before
 * releasing either, including on cancellation. Sequence order is zero based.
 * ZIP downloads and direct desktop movie transfers share this sampling path.
 */
export async function renderSequenceFrames(scene: ChronoScene, opts: SequenceExportOptions, plan: SequenceFramePlan,
  scope: OutputScope, consume: (index: number, image: Blob, frame: OutputScope) => Promise<void>,
  signal?: AbortSignal, onProgress?: SequenceProgress,
  delivery?: { resume: number; replay: boolean; target?: {width:number;height:number}; raw?: (i:number,bytes:Uint8Array)=>Promise<void> }): Promise<string[]> {
  const media = new VisualMediaSession()
  const buffer = new SequenceFrameBuffer(scope, opts.onDelivered)
  // Movie delivery can be smaller than the logical scene. Use the exact
  // encoder dimensions on replay, PNG and direct RGBA paths alike.
  const target = delivery?.target
  media.start()
  let warnings: string[] = []
  try {
    const resume = delivery?.resume ?? 0
    if (!Number.isInteger(resume) || resume < 0 || resume > plan.frameCount) throw Error('Invalid movie resume position.')
    if (resume) onProgress?.(resume, plan.frameCount)
    const first = delivery?.replay && resume < plan.frameCount ? 0 : resume
    for (let i = first; i < plan.frameCount; i++) {
      scope.check(signal)
      const timeMs = sequenceFrameTimeMs(plan, i)
      if (i < resume) {
        const frame = scope.child()
        try { await withRasterSurface(scene,{...opts,timeMs},frame,signal,media,{target},async()=>{}) }
        finally { frame.dispose() }
        continue
      }
      await buffer.deliver(i, timeMs, async frame => {
        if (delivery?.raw) {
          const put = delivery.raw
          await withRasterSurface(scene,{...opts,timeMs},frame,signal,media,{surfaces:buffer,target},async(canvas,issues)=>{
            if (i===first) warnings=issues
            const {width,height} = canvas
            const pixels=frame.own(width*height*4,()=>canvas.getContext('2d')!.getImageData(0,0,width,height).data)
            await put(i,new Uint8Array(pixels.value.buffer,pixels.value.byteOffset,pixels.value.byteLength))
          })
          return
        }
        const result = await renderRasterFrame(scene, { ...opts, timeMs }, frame, signal, media, { surfaces: buffer, target })
        if (i === first) warnings = result.warnings
        await consume(i, result.blob, frame)
      }, signal)
      scope.check(signal)
      onProgress?.(i + 1, plan.frameCount)
    }
    scope.check(signal)
    return warnings
  } finally { buffer.dispose(); media.stop() }
}

/** Public in-scope step for composed output/transport jobs. Invoke only inside
 * an existing OutputResources job; scope owns the returned Blob through its
 * consumer/transport. This avoids recursive admission to the same output queue.
 * Sampling i*1000/fps and rounded frame count preserve the existing behavior.
 */
export async function renderSequenceOutput(scene:ChronoScene,opts:SequenceExportOptions,scope:OutputScope,
  signal?:AbortSignal,onProgress?:SequenceProgress,maxArchiveBytes=128*1024**2):Promise<SequenceExportResult>{
  scope.check(signal)
  const plan=resolveSequenceFramePlan(scene.composition.durationMs,opts.fps??scene.composition.frameRate??30,
    {startTimeMs:opts.startTimeMs,frameCount:opts.frameCount,endTimeMs:opts.endTimeMs})
  const {frameCount}=plan,pattern=opts.pattern??'frame_####'
  if(pattern.length>256)throw new RangeError('Sequence filename pattern exceeds 256 characters.')
  const ext=RASTER_EXTENSION[opts.format],minPad=String(frameCount).length
  const zip=new ZipWriter({scope,maxBytes:maxArchiveBytes})
  let archive:ResourceLease<Blob>|undefined
  try{
    const warnings=await renderSequenceFrames(scene,opts,plan,scope,
      (index,image)=>zip.addBlob(`${formatFrameName(pattern,index+1,minPad)}.${ext}`,image,signal),signal,onProgress)
    scope.check(signal);archive=zip.finishOwned()
    const held=scope.adopt(archive);archive=undefined
    return {blob:held.value,filename:`${scene.composition.id||'scene'}_sequence_${opts.format}.zip`,frameCount,warnings}
  }finally{archive?.release();zip.dispose()}
}

/** Legacy raw sequence Blob. Construction/queued work is bounded, but the final
 * returned raw Blob is caller-owned outside managed lifetime. Editor consumers
 * use acquireSequence; composed MCP jobs use renderSequenceOutput in their scope.
 */
export async function exportSequence(scene:ChronoScene,assets:AssetElementMap,opts:SequenceExportOptions,onProgress?:SequenceProgress):Promise<SequenceExportResult>{
  const lease=await acquireSequence(scene,assets,opts,{},onProgress)
  try{return lease.value}finally{lease.release()}
}
