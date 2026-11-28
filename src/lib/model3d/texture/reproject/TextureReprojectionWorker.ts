import { OneShotWorkerClient } from '../../../resources/jobs'
import type { TextureReprojectionRequest, TextureReprojectionResult } from './textureReprojection'

/** Cancellation destroys the worker and its detached UV and pixel snapshot. */
export const textureReprojectionWorker = new OneShotWorkerClient<TextureReprojectionRequest, TextureReprojectionResult>({
  label: 'Texture reprojection',
  timeoutMs: 15_000,
  createWorker: () => new Worker(new URL('./textureReprojection.worker.ts', import.meta.url)),
})
