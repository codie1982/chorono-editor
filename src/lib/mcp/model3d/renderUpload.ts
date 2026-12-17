import type { DesktopRenderRequest, RenderScope } from '../../../components/desktop/desktopRender'
import type { DesktopRenderHost } from './desktopRender'
import type { ChronoScene } from '../../types'
import { assetSourcePool } from '../../asset/sources'
import { modelRenderShotSample } from '../../model3d/render/modelRenderSequence'
import type { prepareModelRenderGlb } from '../../model3d/render/prepareModelRenderGlb'

interface Preparation {
  controller?: AbortController
  prepared: number
  failure?: string
}
const documents = new WeakMap<AbortSignal, Map<string, Preparation>>()

/** Snapshot preparation progress without publishing GLBs. A cancelled or failed
 * upload leaves no native job, so retain a bounded terminal diagnostic. */
export function preparationStatus(document: AbortSignal, id: string, cancel: boolean) {
  const upload = documents.get(document)?.get(id)
  if (!upload) return
  if (cancel) upload.controller?.abort()
  const state = upload.failure ? 'failed' : !upload.controller || upload.controller.signal.aborted ? 'cancelled' : 'rendering'
  return { state, phase: state === 'rendering' ? 'preparing' : state, completed: 0, prepared: upload.prepared, error: upload.failure }
}

/** Stage remaining poses sequentially for an already reserved desktop job.
 * The first pose has been validated synchronously. Only the committed document
 * and explicit cancellation own this continuation, not the start reply. */
export function uploadSequence(scene: ChronoScene, scope: RenderScope, id: string, request: DesktopRenderRequest,
  document: AbortSignal, api: DesktopRenderHost['api'], check: () => void, capture: typeof prepareModelRenderGlb) {
  const records = documents.get(document) ?? new Map<string, Preparation>()
  documents.set(document, records)
  const controller = new AbortController()
  const signal = AbortSignal.any([document, controller.signal])
  const upload: Preparation = { controller, prepared: 1 }
  records.set(id, upload)
  const validate = () => { signal.throwIfAborted(); check() }
  void assetSourcePool.withAssets(scene.assets, async () => {
    for (let index = 1; index < request.frameCount; index++) {
      validate()
      const shot = modelRenderShotSample(request.shots, index)
      const time = shot ? shot.sourceFrame * 1000 / request.fps : request.startMs + index * 1000 / request.fps
      const bytes = await capture(scene, scope[1], time, request.settings, signal, shot?.cameraId ?? request.cameraId, request.fps, request.target)
      validate()
      await api.put(...scope, id, index, bytes)
      upload.prepared++
    }
    validate()
    await api.submit(...scope, id)
    validate()
    records.delete(id)
  }).catch(async error => {
    await api.cancel(...scope, id).catch(() => undefined)
    if (!signal.aborted) upload.failure = error instanceof Error ? error.message : String(error)
    upload.controller = undefined
    for (const [key, entry] of Array.from(records)) if (records.size > 128 && !entry.controller) records.delete(key)
  })
}
