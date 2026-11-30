import { OneShotWorkerClient } from '../../resources/jobs'
import type { TextureRasterRequest } from './rasterTextureLayers'

/** Isolate preview rasterization and discard worker buffers on cancellation. */
export const textureLayerWorker = new OneShotWorkerClient<TextureRasterRequest, Uint8ClampedArray<ArrayBuffer>>({
  label: 'Texture layers',
  timeoutMs: 5000,
  createWorker: () => new Worker(new URL('./textureLayers.worker.ts', import.meta.url)),
})
