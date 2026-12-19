import type { ParticleFrameBindings } from '@/lib/particles/simulation/ParticleFrameBindings'
import { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { editorResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '../../types'
import type { OverrideMap } from '../../evaluator'
import type { ParamValueMap } from '../../runtime/paramResolver'
import { assetSourcePool } from '../../asset/sources'
import { VisualMediaSession } from './VisualMediaSession'
import { prepareRenderFrame } from '../prepareRenderFrame'
import { videoForLayer, type AssetElementMap } from '../../asset/visual/AssetElementMap'
import { sameVideoTime, videoFrameTime } from '../../asset/visual/videoFrameTime'
import {cancelledJobError} from '../../resources/jobs'
import { modelBoxVideoLayer } from '../../model3d/source/modelBoxView'

/** Await a decoded native frame at the requested source time. A fresh video at
 * 0 seconds may have metadata but no drawable pixels yet, so equal currentTime
 * alone is insufficient. The caller owns the clip pin throughout; timeout and
 * errors and cancellation reject output and release all listeners. */
export async function seekVideoFrame(element: HTMLVideoElement, seconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw cancelledJobError()
  // Some decoders report HAVE_CURRENT_DATA at exact zero before the first
  // decoded video frame is drawable. A tiny positive seek forces that frame.
  if (seconds === 0) seconds = .001
  if (sameVideoTime(element.currentTime, seconds) && !element.seeking && element.readyState >= 2) return
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer); element.removeEventListener('seeked', ready); element.removeEventListener('loadeddata', ready)
      element.removeEventListener('canplay', ready); element.removeEventListener('error', failed)
      signal?.removeEventListener('abort', cancel)
      error ? reject(error) : resolve()
    }
    const ready = () => {
      if (sameVideoTime(element.currentTime, seconds) && !element.seeking && element.readyState >= 2) finish()
    }
    const cancel = () => finish(cancelledJobError())
    signal?.addEventListener('abort', cancel, { once: true })
    const failed = () => finish(new Error('Video frame seek failed.'))
    const timer = setTimeout(() => finish(new Error('Video frame seek timed out.')), 10000)
    element.addEventListener('seeked', ready); element.addEventListener('loadeddata', ready)
    element.addEventListener('canplay', ready); element.addEventListener('error', failed, { once: true })
    try {
      element.pause()
      if (!sameVideoTime(element.currentTime, seconds) || element.seeking) element.currentTime = seconds
      ready()
    } catch (error) { finish(error instanceof Error ? error : new Error(String(error))) }
  })
}

/**
 * An independent final/preview consumer, never the editor viewport's borrowed
 * Map. Resolve full-composition demand, await every required native resource and
 * each clip's source-time frame, then keep pins through callback/encode settlement.
 * Optional caller-owned session supports sequential sequence frames without new
 * video decoder identities each frame. Source URLs are pinned across the job;
 * the creator stops an internally owned session on every success/failure.
 * Optional abort stops preparation (including a supplied job-owned session),
 * but media stays pinned during an already-running callback/encoder. Work owns
 * its output cleanup and must actually settle before these pins are dropped.
 * `timeMs` is absolute composition time in milliseconds. `paramValues` is the
 * caller's parameter snapshot for this frame. A supplied `overrides` map must
 * already contain the final evaluated frame (including drivers); it is borrowed
 * without another runtime tick. The same map prepares resources and reaches
 * `work`, so resource selection cannot evaluate a different default-param frame.
 * Isolated source captures may specify `rootIds` to require the given layers'
 * media independently of their placement or visibility in the 2D composition.
 * This bypasses the composition background. Supply only the isolated scene
 * so video seeking and simulation preparation address the same source.
 */
export async function withMediaFrame<T>(scene: ChronoScene, timeMs: number, context: CanvasRenderingContext2D,
  options: { includeBackground?: boolean; rootIds?: readonly string[]; overrides?: OverrideMap;paramValues?:ParamValueMap;signal?:AbortSignal; particleSession?: ParticleSimulationSession; particleFrames?: ParticleFrameBindings }, work: (assets: AssetElementMap, overrides: OverrideMap) => T | Promise<T>,
  supplied?: VisualMediaSession): Promise<T> {
  return assetSourcePool.withAssets(scene.assets, async () => {
    const owner = supplied ?? new VisualMediaSession()
    const check=()=>{if(options.signal?.aborted)throw cancelledJobError()}
    let particleOwner: ParticleSimulationSession | undefined
    let preparing=true
    const abort=()=>{if(preparing)owner.stop()}
    options.signal?.addEventListener('abort',abort,{once:true})
    if (!supplied) owner.start()
    try {
      check()
      const frame = prepareRenderFrame(scene, timeMs, options.overrides, options.paramValues)
      owner.request({ frame, context, includeBackground: options.includeBackground, rootIds: options.rootIds })
      await owner.ready()
      preparing=false;check()
      const simulations = frame.scene.layers.filter(layer => layer.particleEmitter?.mode === 'simulation')
      if (simulations.length && !options.particleFrames) {
        particleOwner = options.particleSession ?? new ParticleSimulationSession(editorResourceBudget)
        for (const layer of simulations) { check(); await particleOwner.prepareFrame(scene, layer, timeMs, options.signal) }
      }
      const assets = owner.elements(true, options.particleFrames ?? particleOwner)
      Object.defineProperty(assets, 'finalOutput', { value: true, enumerable: false })
      for (const layer of frame.scene.layers) {
        const videoLayer = modelBoxVideoLayer(layer) ?? layer
        if (!videoLayer.video) continue
        const element = videoForLayer(assets, videoLayer.id, videoLayer.video.assetId)
        if (element) await seekVideoFrame(element, videoFrameTime(videoLayer, timeMs, element.duration), options.signal)
      }
      check()
      const result=await work(assets, frame.overrides);check();return result
    } catch(error){check();throw error
    } finally {options.signal?.removeEventListener('abort',abort);if (!supplied) owner.stop(); if (particleOwner && !options.particleSession) particleOwner.dispose() }
  })
}
