import type { DesktopRenderJob, DesktopRenderRequest, RenderScope, desktopRender } from '../../../components/desktop/desktopRender'
import { shaderReport } from '../../model3d/material/toonSurface'
import { defaultModelEnvironment } from '../../model3d/renderSettings/modelEnvironment'
import type { ModelRenderSettings } from '../../model3d/renderSettings/modelRenderSettings'
import { modelBoxSourceHash } from '../../model3d/render/modelBoxOutput'
import { prepareModelRenderGlb } from '../../model3d/render/prepareModelRenderGlb'
import { activeSceneCamera } from '../../model3d/source/modelSceneObjects'
import { editorDocumentEpoch } from '../source/EditorSourceIdentity'
import { uploadSequence } from './renderUpload'
import type { MCPHost } from '../editor'
import type { ChronoScene } from '../../types'

type Queue = Pick<NonNullable<ReturnType<typeof desktopRender>>, 'begin' | 'put' | 'submit' | 'cancel' | 'list' | 'frame' | 'getComposition' | 'setComposition'>
  & Partial<Pick<NonNullable<ReturnType<typeof desktopRender>>, 'capacity' | 'sample' | 'channelArchive' | 'formats'>>
export interface DesktopRenderHost { api: Queue; projectKey?: string }
export interface DesktopRenderRef {
  layerId: string
  outputId: string
  documentEpoch: string
  projectKey?: string
}

/** Use the native preview's environment (including the default sky) for CPU PNG.
 * The host owns the project key. The source scene and active camera stay unchanged. */
export function desktopStill(scene: ChronoScene, layerId: string, settings: ModelRenderSettings,
  revision: number, timeMs: number): DesktopRenderRequest {
  const project = scene.projectModelScenes?.find(item => item.id === layerId)
  const layer = scene.layers.find(item => item.type === 'model3d' && item.id === layerId)
  const model = project?.model3d ?? layer?.model3d
  if (!model || (project && layer)) throw new Error('Choose an unambiguous 3D source.')
  const camera = activeSceneCamera(model)
  const cpu = settings.device === 'cpu'
  const environment = model.renderEnvironment ?? defaultModelEnvironment()
  return { settings, renderer: cpu ? 'cpu-embree' : 'gpu-webgl2', revision, startMs: timeMs,
    fps: project ? 30 : scene.composition.frameRate, frameCount: 1, range: 'frame', passes: ['beauty'],
    cameraId: camera?.id, cameraName: camera?.name, autoSave: false,
    environment: cpu ? { ...environment, visible: false } : environment,
    name: project?.name ?? layer?.name, modelSourceHash: layer ? modelBoxSourceHash(scene, layer) : undefined }
}

/** Borrow the editor's pinned inputs until submit. No GLB crosses the MCP
 * transport. Cancel only the reservation made here if the document changes. */
export async function submitDesktopRender(host: MCPHost, desktop: DesktopRenderHost, scene: ChronoScene, layerId: string,
  request: DesktopRenderRequest, signal?: AbortSignal, capture = prepareModelRenderGlb) {
  const { api, projectKey } = desktop
  const { editor } = host
  const documentEpoch = editorDocumentEpoch(editor)
  const scope: RenderScope = [projectKey, layerId]
  const lifetime = signal ? AbortSignal.any([signal, editor.getDocumentSignal()]) : editor.getDocumentSignal()
  const checkSource = () => {
    if (editor.getRevision() !== request.revision || editor.getScene() !== scene || editor.isTransactionActive()
        || editorDocumentEpoch(editor) !== documentEpoch || host.getSourceDocument?.().draft)
      throw new Error('Scene changed while preparing 3D render; finish editing and retry.')
  }
  const check = () => { lifetime.throwIfAborted(); checkSource() }
  let outputId: string | undefined
  try {
    check()
    const bytes = await capture(scene, layerId, request.startMs, request.settings, lifetime, request.shots?.[0].cameraId ?? request.cameraId, request.fps, request.target)
    check()
    outputId = await api.begin(...scope, request)
    check()
    await api.put(...scope, outputId, 0, bytes)
    check()
    if (request.frameCount > 1) {
      uploadSequence(scene, scope, outputId, request, editor.getDocumentSignal(), api, checkSource, capture)
    } else {
      await api.submit(...scope, outputId)
      check()
    }
    return { desktop: { outputId, projectKey, layerId, documentEpoch }, revision: request.revision,
      shaderReport:shaderReport(request.settings), settings: request.settings, timeMs: request.startMs, cameraId: request.cameraId, renderer: request.renderer,
      background: request.settings.device === 'cpu' || request.transparentToon ? 'transparent' : request.environment?.visible ? 'hdri' : 'opaque',
      passes: request.passes, ao: request.ao, focus: request.focus, target: request.target, shots: request.shots, frameCount: request.frameCount, fps: request.fps, range: request.range }
  } catch (error) {
    if (outputId) await api.cancel(...scope, outputId).catch(() => undefined)
    throw error
  }
}

/** Look up a broker-owned job only in the originating document and folder.
 * Desktop verifies the PNG hash before releasing bytes. */
export async function lookupDesktopRender(host: MCPHost, ref: DesktopRenderRef) {
  const desktop = host.render
  if (!desktop || ref.projectKey !== desktop.projectKey || ref.documentEpoch !== editorDocumentEpoch(host.editor))
    throw new Error('The render belongs to a different document.')
  const scope: RenderScope = [desktop.projectKey, ref.layerId]
  const job = (await desktop.api.list(...scope)).find(item => item.id === ref.outputId)
  if (!job) throw new Error('The requested render output is unavailable.')
  return { job, scope, api: desktop.api }
}

/** Translate native lifecycle states to the established MCP status vocabulary. */
export function desktopRenderStatus(job: DesktopRenderJob) {
  const state = job.state === 'completed' ? 'complete' : job.state === 'interrupted' || job.state === 'failed'
    ? 'failed' : job.state === 'cancelled' ? 'cancelled' : 'rendering'
  return { state, phase: job.state, completed: job.completed, warnings: job.warnings.join(' '),
    ...(state === 'failed' && { error: job.error || 'The render was interrupted.' }) }
}
