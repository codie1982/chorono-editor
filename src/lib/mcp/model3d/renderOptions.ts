import type { DesktopRenderRequest } from '../../../components/desktop/desktopRender'
import type { ModelRenderShot } from '../../model3d/render/modelRenderSequence'
import { planModelRenderSequence } from '../../model3d/render/modelRenderSequence'
import { PRIMITIVE_SELECTION_INSTANCE } from '../../model3d/modeling/poly/primitiveSource'
import type { Model3DData } from '../../model3d/types'

import { bakeSettings, aoSettings, supportsTransparentToon, estimatedFrameBytes, MAX_OUTPUT_BYTES, renderPasses, type RenderPass } from '../../model3d/render/renderPasses'

interface RenderOptions {
  focus?: DesktopRenderRequest['focus']
  ao?: DesktopRenderRequest['ao']
  passes?: RenderPass[]
  cameraId?: string
  background?: 'opaque' | 'transparent' | 'hdri'
  target?: { mode: 'only' | 'exclude' | 'visible'; primitiveId?: string; instanceId?: string }
  fps?: number
  frameCount?: number
  timeMs?: number
  shots?: ModelRenderShot[]
}

/** Resolve only authored IDs; the caller cannot spoof a target name or select
 * a node belonging to another instance. Legacy primary is verified at capture. */
function resolveTarget(model: Model3DData, target: NonNullable<RenderOptions['target']>) {
  const { primitiveId, instanceId, mode } = target
  if (!!primitiveId === !!instanceId) throw new Error('Choose exactly one primitiveId or instanceId.')
  if (primitiveId) {
    const object = model.modeling?.objects.find(item => item.id === primitiveId && item.renderable !== false)
    if (!object) throw new Error('Unknown or disabled primitive.')
    return { mode, instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.id, name: object.name }
  }
  const instances = model.content?.instances
  const instance = instances && Object.hasOwn(instances, instanceId!) ? instances[instanceId!] : undefined
  if (instance?.renderable === false || (!instance && (instances || instanceId !== 'primary')))
    throw new Error('Unknown or disabled model instance.')
  return { mode, instanceId: instanceId!, nodeId: Object.keys(instance?.nodes ?? {})[0] ?? instanceId!, name: instance?.name || instanceId! }
}

/** Use the native queue budget even for checkOnly and before GLB capture. */
function withinBudget(request: DesktopRenderRequest, maxBytes = MAX_OUTPUT_BYTES) {
  const { width, height, device } = request.settings
  if (estimatedFrameBytes(width * height, request.frameCount, device === 'cpu', request.passes, request.settings.toonFinish?.compactBeauty) > maxBytes)
    throw new Error(maxBytes === MAX_OUTPUT_BYTES ? 'Estimated frame data exceeds 4 GiB. Reduce the range or resolution.'
      : 'Estimated frame data exceeds available storage. Free disk space or shorten the range.')
  return request
}

/** Validate before allocating a queue slot. Times are source milliseconds,
 * shots are inclusive source indices with the same cut rule as Render Settings. */
export function withRenderOptions(base: DesktopRenderRequest, model: Model3DData, options: RenderOptions, durationMs: number, maxBytes?: number): DesktopRenderRequest {
  const { settings } = base
  const cpu = settings.device === 'cpu'
  const fps = options.fps ?? base.fps
  if (settings.format !== 'png' || !Number.isFinite(fps) || fps < 1 || fps > 120)
    throw new Error('Desktop render requires PNG at 1–120 fps.')
  const background = options.background ?? (cpu ? 'transparent' : base.environment?.visible ? 'hdri' : 'opaque')
  const transparentToon = background === 'transparent' && supportsTransparentToon(settings,base.renderer)
  if (!transparentToon && (cpu !== (background === 'transparent') || (!cpu && options.target?.mode === 'only')))
    throw new Error('Transparent or isolated model output requires CPU or WebGL2 Toon (material or ramp). Opaque and HDRI backgrounds require GPU.')
  if (background === 'hdri' && !base.environment?.hdrHash) throw new Error('Choose an HDRI in Render Settings first.')
  const passes = renderPasses(options.passes, cpu, options.target?.mode === 'only', transparentToon, options.target?.mode === 'visible', settings.shader, !!settings.gi, !!settings.transport)
  if(passes.includes('indirectDiffuse')&&!settings.toonGI?.enabled)throw Error('Enable Toon GI before requesting Indirect Diffuse.')
  const request = { ...base, fps, passes, focus: bakeSettings(passes, options.focus), ao: aoSettings(passes, options.ao), transparentToon, target: options.target && resolveTarget(model, options.target),
    environment: base.environment && { ...base.environment, visible: background === 'hdri' } }
  const cameras = new Map(model.sceneObjects?.objects.filter(c => c.kind === 'camera' && c.renderable !== false).map(c => [c.id,c.name]))
  if (options.shots) {
    if (options.cameraId || options.frameCount !== undefined || options.timeMs !== undefined)
      throw new Error('Use shots without cameraId, frameCount or timeMs.')
    const plan = planModelRenderSequence(options.shots, cameras, Math.ceil(durationMs * fps / 1000) - 1)
    if (plan.error) throw new Error(plan.error)
    return withinBudget({ ...request, cameraId: undefined, cameraName: undefined, range: 'camera-sequence',
      startMs: plan.items[0].firstFrame * 1000 / fps, frameCount: plan.frameCount,
      shots: plan.items.map(({error: _, ...shot}) => shot) }, maxBytes)
  }
  const cameraId = options.cameraId ?? base.cameraId
  if (!cameraId || !cameras.has(cameraId)) throw new Error('The 3D scene needs an enabled output camera.')
  const frameCount = options.frameCount ?? 1
  if (frameCount > 1 && base.startMs + (frameCount - 1) * 1000 / fps >= durationMs)
    throw new Error('The animation extends beyond the source duration.')
  return withinBudget({ ...request, cameraId, cameraName: cameras.get(cameraId), frameCount, range: frameCount > 1 ? 'animation' : 'frame' }, maxBytes)
}
