import type { ChronoScene } from '../../types'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import type { ModelRenderSettings } from '../../model3d/renderSettings/modelRenderSettings'
import { prepareModelParticleRenderCapture } from '../../model3d/render/modelParticleRenderCapture'
import { captureModelRenderGlb } from '../../model3d/render/captureModelRenderGlb'
import { emptyScene } from '../../defaults'
import { projectModelDraftOwner } from '../../model3d/source/projectModelScenes'

/** Freeze an authored 3D layer at composition time or a standalone project
 * model at its local time (milliseconds), then use
 * the final-output media owner and the same GLB exporter as the Render panel.
 * The editor canvas is borrowed only while source models/textures are pinned;
 * the returned bytes own no browser or GPU resources. 2D box media is ignored
 * because this operation renders the inner 3D scene from its output camera. */
export async function prepareModelRenderGlb(scene: ChronoScene, layerId: string, timeMs: number,
  settings: ModelRenderSettings, signal?: AbortSignal): Promise<Uint8Array> {
  const project = scene.projectModelScenes?.find(item => item.id === layerId)
  const renderScene = project ? { ...emptyScene(), assets: scene.assets, layers: [projectModelDraftOwner(project)] } : scene
  const source = renderScene.layers.find(item => item.id === layerId)?.model3d
  const frame = prepareRenderFrame(renderScene, timeMs)
  const layer = frame.scene.layers.find(item => item.id === layerId)
  if (!source || !layer || layer.type !== 'model3d' || !layer.model3d) throw new Error('Choose an existing 3D scene layer.')
  const particles = await prepareModelParticleRenderCapture(renderScene, source, layer.id, { startMs: timeMs, fps: 30, frameCount: 1 }, signal)
  try {
    return await captureModelRenderGlb(frame.scene, layer, timeMs, settings.width, settings.height, particles.framesAt(timeMs), signal)
  } finally {
    particles.release()
  }
}
