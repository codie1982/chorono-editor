import { rasterTextureLayers, type TextureRasterRequest } from './rasterTextureLayers'

/** The client owns cancellation and can terminate this detached CPU job. */
self.onmessage = (event: MessageEvent<TextureRasterRequest>) => {
  try {
    const result = rasterTextureLayers(event.data)
    self.postMessage({ kind: 'result', result }, { transfer: [result.buffer] })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
