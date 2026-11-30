import { planTextureSurfaceStroke } from './planTextureSurfaceStroke'
import type { TextureSurfaceRequest } from './TextureSurfaceWorkerClient'

/** Convert one bounded immutable visibility snapshot into portable patches. */
self.onmessage = (event: MessageEvent<TextureSurfaceRequest>) => {
  try {
    const { frame, brush, points, tiles } = event.data
    self.postMessage({ kind: 'result', result: planTextureSurfaceStroke(frame, brush, points, tiles) })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
