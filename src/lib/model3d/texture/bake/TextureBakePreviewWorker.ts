import { OneShotWorkerClient } from '../../../resources/jobs'
import type { TextureBakePreview, TextureBakePreviewRequest } from './textureBakeSource'

/** A preview owns its worker until it finishes, is replaced or is cancelled. */
export const textureBakePreviewWorker = new OneShotWorkerClient<TextureBakePreviewRequest, TextureBakePreview>({
  label: 'Texture bake',
  timeoutMs: 10_000,
  createWorker: () => new Worker(new URL('./textureBakePreview.worker.ts', import.meta.url)),
})
