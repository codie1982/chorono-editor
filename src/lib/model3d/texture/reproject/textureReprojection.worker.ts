import { reprojectTexturePixels } from './reprojectTexturePixels'
import type { TextureReprojectionRequest } from './textureReprojection'

/** The worker owns the replay until it publishes the detached result or is
 * terminated. A failed job never returns a partial atlas. */
self.onmessage = (event: MessageEvent<TextureReprojectionRequest>) => {
  try {
    const result = reprojectTexturePixels(event.data)
    self.postMessage({ kind: 'result', result }, { transfer: [result.pixels.buffer] })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
