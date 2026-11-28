import { previewTextureBake } from './previewTextureBake'
import type { TextureBakePreviewRequest } from './textureBakeSource'

/** Produce diagnostic bytes for a detached cage solve. Worker termination
 * cancels the job without publishing partial results. */
self.onmessage = (event: MessageEvent<TextureBakePreviewRequest>) => {
  try {
    const result = previewTextureBake(event.data)
    const transfer = [result.pixels.buffer]
    const map = result.normalPixels ?? result.aoPixels
    if (map) transfer.push(map.buffer)
    self.postMessage({ kind: 'result', result }, { transfer })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
