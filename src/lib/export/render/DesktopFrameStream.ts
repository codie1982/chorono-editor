import { videoProfile } from '../../../../packages/desktop/render/videoProfiles.cjs'
import type { ChronoScene } from '../../types'
import type { VideoDelivery } from '../choronoRender/videoDelivery'
import type { OutputScope } from '../resources'
import type { SequenceFramePlan } from '../sequence/SequenceFramePlan'
import { renderSequenceFrames, type SequenceExportOptions, type SequenceProgress } from '../sequence/SequenceExportEngine'

interface StreamRequest extends VideoDelivery {
  version: 1
  width: number
  height: number
  frameCount: number
  fps: number
  audio?: Uint8Array
  maxBytes: number
}

/** Narrow preload contract for a single ordered desktop delivery. No local
 * paths cross the bridge. Tokens belong to the host until finish or cancel. */
export interface DesktopFrameStream {
  beginFrameStream(request: StreamRequest): Promise<string>
  putComposite(token: string, index: number, bytes: Uint8Array): Promise<void>
  finishFrameStream(token: string): Promise<{
    format: string
    codec: string
    sampleRate?: number
    frameCount: number
    bytes: Uint8Array<ArrayBuffer>
  }>
  cancelExport(token?: string): Promise<void>
}

/** Borrow the caller's admitted scope and mix. The host acknowledges each
 * zero-based PNG before the next frame is sampled. A rejected write, abort
 * or failed finish cancels only this token. The returned movie stays charged
 * to the parent until the caller releases the job. */
export async function streamDesktopMovie(host: DesktopFrameStream, scene: ChronoScene,
  options: SequenceExportOptions & { onFinishing?: () => void }, plan: SequenceFramePlan,
  request: StreamRequest, scope: OutputScope, signal?: AbortSignal, report?: SequenceProgress) {
  scope.check(signal)
  const profile = videoProfile(request.format, request)
  const token = await host.beginFrameStream(request)
  let finished = false
  let cancelling: Promise<void> | undefined
  const cancel = () => { cancelling ??= host.cancelExport(token).catch(() => undefined) }
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    scope.check(signal)
    const warnings = await renderSequenceFrames(scene, options, plan, scope, async (index, image, frame) => {
      const buffer = await frame.prepare(image.size, () => image.arrayBuffer(), b => b.byteLength, () => {}, 'derived', signal)
      await host.putComposite(token, index, new Uint8Array(buffer.value))
    }, signal, report)
    options.onFinishing?.()
    const result = await scope.prepare(request.maxBytes, () => host.finishFrameStream(token), value => {
      const { bytes, format, codec, sampleRate, frameCount } = value
      if (!(bytes instanceof Uint8Array) || bytes.byteLength < 32 || bytes.byteLength > request.maxBytes ||
          format !== request.format || codec !== profile.codec || sampleRate !== request.sampleRate || frameCount !== plan.frameCount)
        throw new Error('Invalid desktop movie delivery.')
      return bytes.byteLength
    }, () => {}, 'derived', signal)
    finished = true
    try {
      const { bytes } = result.value
      const movie = scope.own(bytes.byteLength, () => new Blob([bytes], { type: profile.mime }))
      return { blob: movie.value, frameCount: plan.frameCount, warnings }
    } finally { result.release() }
  } finally {
    signal?.removeEventListener('abort', cancel)
    if (!finished) cancel()
    await cancelling
  }
}
