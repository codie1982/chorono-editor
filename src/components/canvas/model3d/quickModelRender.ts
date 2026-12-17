import type { DesktopRenderRequest, RenderScope, desktopRender } from '@/components/desktop/desktopRender'
import { assetSourcePool } from '@/lib/asset/sources'
import { prepareModelRenderGlb } from '@/lib/model3d/render/prepareModelRenderGlb'
import { modelBoxSourceHash } from '@/lib/model3d/render/modelBoxOutput'
import { renderPasses, type RenderPass } from '@/lib/model3d/render/renderPasses'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { defaultModelEnvironment, assertModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import { defaultModelRenderSettings, assertModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { isModelBoxLocked, modelCameraRenderSize } from '@/lib/model3d/source/modelBoxSizing'
import { modelBoxCameraTarget } from '@/lib/model3d/source/modelBoxView'
import { frameToMs } from '@/lib/timeline/coordinates'
import type { ChronoScene, Layer } from '@/lib/types'

export interface QuickRenderHost {
  scope: RenderScope
  document: AbortSignal
  getScene(): ChronoScene
  getRevision(): number
  timeMs: number
  openEditor(): void
  apply?(command: EditorCommand): void
}

export interface QuickRenderOptions {
  frame: number
  passes?: RenderPass[]
  quality: 'draft' | 'standard' | 'high'
  background: 'opaque' | 'transparent' | 'hdri'
}

type Queue = Pick<NonNullable<ReturnType<typeof desktopRender>>, 'begin' | 'put' | 'submit' | 'cancel'>

/** A still may target any complete or partial source frame inside the
 * composition, starting at frame zero. The exclusive endpoint is not a frame. */
export function lastQuickRenderFrame(scene: ChronoScene): number {
  return Math.max(0, Math.ceil(scene.composition.durationMs * scene.composition.frameRate / 1000) - 1)
}

/** Validate a fully committed, camera-sized box. Native WebGL2 produces an
 * opaque image, Embree preserves alpha. Use existing engine quality controls
 * without writing a renderer preference or environment into the 3D source. */
export function quickRenderRequest(scene: ChronoScene, layer: Layer, revision: number, options: QuickRenderOptions): DesktopRenderRequest {
  const data = layer.model3d
  if (!data || layer.instanceOf || layer.locked || layer.hidden || layer.frozen || !scene.layers.includes(layer))
    throw new Error('Select a visible, editable 3D layer.')
  if (data.boxView?.kind !== 'scene-camera' || !isModelBoxLocked(layer)) throw new Error('Choose a scene camera before rendering.')
  const camera = modelBoxCameraTarget(data)
  if (!camera) throw new Error('The 3D camera is unavailable.')
  const { width, height } = modelCameraRenderSize(data)
  if (width !== layer.size?.width || height !== layer.size?.height) throw new Error('Match the box to the camera resolution first.')
  const fps = scene.composition.frameRate
  if (!Number.isFinite(fps) || fps < 1 || fps > 120 || !Number.isInteger(options.frame) ||
    options.frame < 0 || options.frame > lastQuickRenderFrame(scene)) throw new Error('Choose a frame within the composition at 1–120 fps.')
  const transparent = options.background === 'transparent'
  const environment = { ...(data.renderEnvironment ?? defaultModelEnvironment()), visible: options.background === 'hdri' }
  if (environment.visible && !environment.hdrHash) throw new Error('Choose an HDRI in the 3D editor first.')
  assertModelEnvironment(environment)
  const settings: DesktopRenderRequest['settings'] = { ...(data.render ?? defaultModelRenderSettings()), width, height,
    device: transparent ? 'cpu' : 'gpu', format: 'png',
    antiAliasing: options.quality === 'high' ? 'high' : 'standard',
    samples: options.quality === 'draft' ? 4 : options.quality === 'high' ? 64 : 32 }
  assertModelRenderSettings(settings)
  return { settings, environment, passes: renderPasses(options.passes, transparent, false), renderer: transparent ? 'cpu-embree' : 'gpu-webgl2', fps,
    range: 'frame', frameCount: 1, startMs: frameToMs(options.frame, fps), revision,
    name: layer.name, cameraId: camera.id, cameraName: camera.name, autoSave: false, modelSourceHash: modelBoxSourceHash(scene, layer) }
}

/** Capture before reserving the queue slot. Reject a changed source before
 * each asynchronous handoff. If cancellation races begin/put/submit, cancel
 * the newly allocated job in its original project scope. Submitted jobs
 * subsequently belong to the desktop queue, including after panel closure. */
export async function submitQuickRender(host: QuickRenderHost, options: QuickRenderOptions, api: Queue, signal: AbortSignal,
  capture = prepareModelRenderGlb): Promise<string> {
  const scene = host.getScene(), revision = host.getRevision(), scope = host.scope
  const layer = scene.layers.find(item => item.id === scope[1])
  if (!layer) throw new Error('The selected 3D layer was removed.')
  const request = quickRenderRequest(scene, layer, revision, options)
  const lifetime = AbortSignal.any([signal, host.document])
  const checkSource = () => {
    lifetime.throwIfAborted()
    if (scene !== host.getScene() || revision !== host.getRevision()) throw new Error('The source changed. Start Quick Render again.')
  }
  checkSource()
  const pin = assetSourcePool.retainAssets(scene.assets)
  let id: string | undefined
  try {
    const bytes = await capture(scene, layer.id, request.startMs, request.settings, lifetime, request.cameraId, request.fps)
    checkSource()
    id = await api.begin(...scope, request)
    checkSource()
    await api.put(...scope, id, 0, bytes)
    checkSource()
    await api.submit(...scope, id)
    checkSource()
    return id
  } catch (error) {
    if (id) await api.cancel(...scope, id).catch(() => undefined)
    throw error
  } finally { pin.release() }
}
