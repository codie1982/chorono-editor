import type { ParticleMeasurementFrame } from '@/lib/particles/inspection'
import { withMediaFrame } from '@/lib/render/media/withMediaFrame'
import type { ChronoScene, Layer } from '@/lib/types'
import { modelResourceLookup } from '../inspection/modelResourceLookup'
import { sampleJointPointLights, type JointPointLight } from '../animation/jointPointLights'
import { activeSceneCamera } from '../source/modelSceneObjects'
import { filterModelRenderTarget, type ModelRenderTarget } from './modelRenderTarget'

/**
 * Freeze an already evaluated 3D layer for final Render at composition time
 * (milliseconds). Borrow the model and texture assets of this frame through
 * the final-output media owner until GLB export settles. The selected output
 * camera and explicit solver-free particle frames are the only view inputs.
 * The canvas measures the 3D output, not the 2D placement. Pin the layer
 * directly so a translated or grouped box cannot cull its own source.
 * Optional point-light attachments share this pose and the evaluated glow
 * opacity, even when only a subset of the geometry is exported.
 */
export async function captureModelRenderGlb(scene: ChronoScene, layer: Layer, timeMs: number, width: number, height: number,
  frames: readonly ParticleMeasurementFrame[], signal?: AbortSignal, target?: ModelRenderTarget, cameraId?: string,
  jointLights: readonly JointPointLight[] = []): Promise<Uint8Array> {
  signal?.throwIfAborted()
  if (layer.type !== 'model3d' || !layer.model3d) throw new Error('Choose an existing 3D scene layer.')
  const camera = cameraId === undefined ? activeSceneCamera(layer.model3d)
    : layer.model3d.sceneObjects?.objects.find(object => object.kind === 'camera' && object.id === cameraId && object.renderable !== false)
  if (!camera) throw new Error('The 3D scene needs an enabled output camera.')
  const data = { ...layer.model3d, boxView: { kind: 'scene-camera' as const, cameraId: camera.id } }
  const isolated: ChronoScene = { ...scene, layers: [{ ...layer, model3d: data, hidden: false }], timelines: [], stateMachines: [] }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare the 3D render surface.')
  return withMediaFrame(isolated, timeMs, context, { signal, rootIds: [layer.id], includeBackground: false }, async assets => {
    signal?.throwIfAborted()
    const lookup = modelResourceLookup(assets), resource = lookup(data.assetId)
    if (!resource?.exportGlb) throw new Error('The selected 3D source cannot export a GLB scene.')
    const lit = sampleJointPointLights(scene, layer.id, data, timeMs, jointLights, lookup)
    const bytes = await resource.exportGlb(target ? filterModelRenderTarget(lit, target, resource.inventory) : lit,
      width, height, lookup, target?.mode === 'only' ? [] : frames)
    signal?.throwIfAborted()
    return bytes
  })
}
