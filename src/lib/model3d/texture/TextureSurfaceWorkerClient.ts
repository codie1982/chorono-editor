import { OneShotWorkerClient } from '../../resources/jobs'
import type { TextureBrush, TextureStrokePoint } from './textureLayerSource'
import type { TextureSurfaceFrame } from './textureSurfaceProjection'
import type { TextureSurfacePlan } from './planTextureSurfaceStroke'

export interface TextureSurfaceRequest {
  readonly frame: TextureSurfaceFrame
  readonly brush: TextureBrush
  readonly points: readonly TextureStrokePoint[]
  readonly tiles: readonly number[]
}

/** Isolate polygon visibility and triangulation from pointer interaction. */
export const textureSurfaceWorker = new OneShotWorkerClient<TextureSurfaceRequest, TextureSurfacePlan>({
  label: 'Texture surface brush',
  timeoutMs: 5000,
  createWorker: () => new Worker(new URL('./textureSurface.worker.ts', import.meta.url)),
})
