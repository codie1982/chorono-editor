import { emptyScene } from '../../defaults'
import { defaultModelRenderSettings } from '../renderSettings/modelRenderSettings'
import { modelDefaults, newModelLayer } from '../source/modelDefaults'
import { addSceneObject, cameraFromView } from '../source/modelSceneObjects'
import { triangleDocument } from './fixtures'

/** Fresh camera pair in world metres. The perspective camera stays active
 * even when a separate box explicitly previews the orthographic camera. */
export function dataWithCameras() {
  const base = modelDefaults('mesh')
  const first = cameraFromView('cameraA', { ...base.camera, projection: 'perspective', orthoHeight: 3 }, 'Front')
  const second = cameraFromView('cameraB', { ...base.camera, yaw: -40, projection: 'orthographic', orthoHeight: 5 }, 'Side')
  return addSceneObject(addSceneObject(base, first), second)
}

/** Detached portable triangle project. Free box size, render dimensions and
 * composition pixels are deliberately distinct to detect accidental coupling. */
export function modelBoxScene(cameraCount: 0 | 2, width = 100, height = 100) {
  const scene = emptyScene()
  scene.assets = [{ id: 'mesh', type: 'model3d', name: 'Triangle.gltf',
    url: `data:model/gltf+json;base64,${btoa(JSON.stringify(triangleDocument()))}` }]
  const layer = newModelLayer('box', 'mesh')
  layer.size = { width: 460, height: 280 }
  layer.model3d = { ...(cameraCount === 2 ? dataWithCameras() : layer.model3d!),
    render: { ...defaultModelRenderSettings(), width, height } }
  scene.layers = [layer]
  return scene
}
