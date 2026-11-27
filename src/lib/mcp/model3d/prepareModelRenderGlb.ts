import type { ChronoScene } from '../../types'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { withMediaFrame } from '../../render/media/withMediaFrame'
import { activeSceneCamera } from '../../model3d/source/modelSceneObjects'
import type { ModelRenderSettings } from '../../model3d/renderSettings/modelRenderSettings'

/** Freeze one authored 3D layer at composition time (milliseconds), then use
 * the final-output media owner and the same GLB exporter as the Render panel.
 * The editor canvas is borrowed only while source models/textures are pinned;
 * the returned bytes own no browser or GPU resources. 2D box media is ignored
 * because this operation renders the inner 3D scene from its output camera. */
export async function prepareModelRenderGlb(scene: ChronoScene, layerId: string, timeMs: number,
  settings: ModelRenderSettings, signal?: AbortSignal): Promise<Uint8Array> {
  const frame = prepareRenderFrame(scene, timeMs)
  const layer = frame.scene.layers.find(item => item.id === layerId)
  if (!layer || layer.type !== 'model3d' || !layer.model3d) throw new Error('Choose an existing 3D scene layer.')
  const camera = activeSceneCamera(layer.model3d)
  if (!camera) throw new Error('The 3D scene needs an enabled output camera.')
  const model3d = { ...layer.model3d, boxView: { kind: 'scene-camera' as const, cameraId: camera.id } }
  const isolated: ChronoScene = { ...frame.scene, layers: [{ ...layer, model3d, hidden: false }], timelines: [], stateMachines: [] }
  const canvas = document.createElement('canvas')
  canvas.width = settings.width; canvas.height = settings.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare the 3D render surface.')
  return withMediaFrame(isolated, timeMs, context, { signal }, async assets => {
    const resource = assets.modelForAsset?.(model3d.assetId)
    if (!resource?.exportGlb) throw new Error('The selected 3D source cannot export a GLB scene.')
    return resource.exportGlb(model3d, settings.width, settings.height, assets.modelForAsset?.bind(assets))
  })
}
