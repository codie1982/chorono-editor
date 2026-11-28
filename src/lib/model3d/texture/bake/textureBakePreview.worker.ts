import { previewTextureBake } from './previewTextureBake'
import type { TextureBakePreviewRequest } from './textureBakeSource'

/** Produce diagnostic bytes for a detached cage solve. Worker termination
 * cancels the job without publishing partial results. */
self.onmessage = (event: MessageEvent<TextureBakePreviewRequest>) => {
  try {
    const result = previewTextureBake(event.data)
    self.postMessage({ kind: 'result', result }, { transfer: result.normalPixels ? [result.pixels.buffer, result.normalPixels.buffer] : [result.pixels.buffer] })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
