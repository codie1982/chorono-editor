import { OneShotWorkerClient } from '../../../resources/jobs'
import type { TextureBakeOutput, TextureBakeOutputRequest } from './textureBakeOutput'

/** Own one cancellable full-resolution bake and its encoder. The caller
 * holds a managed memory reservation through publication of the PNG. */
export const textureBakeOutputWorker = new OneShotWorkerClient<TextureBakeOutputRequest, TextureBakeOutput, number>({
  label: 'Full-resolution texture bake',
  timeoutMs: 600_000,
  createWorker: () => new Worker(new URL('./textureBakeOutput.worker.ts', import.meta.url)),
})
