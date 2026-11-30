import type { Layer } from '../../types'
import type { Model3DData } from '../types'
import type { ModelViewCamera } from '../inspection/types'
import { activeSceneCamera, cameraFromView, updateSceneObject, viewFromCamera, type ModelSceneCamera } from './modelSceneObjects'

/** Source shown inside a model layer's 2D rectangle. Undefined preserves the
 * original automatic output-camera behavior for existing projects. Media
 * assets are scene-owned IDs; native decoders and camera handles are never saved. */
export type ModelBoxView =
  | { kind: 'box-camera' }
  | { kind: 'scene-camera'; cameraId: string }
  | { kind: 'image' | 'video'; assetId: string }

/** Resolve the output view in Y-up metres. A missing explicit camera fails
 * instead of silently rendering from an unrelated camera. */
export function modelBoxCamera(data: Model3DData): ModelViewCamera {
  const selected = modelBoxCameraTarget(data)
  if (selected) return viewFromCamera(selected)
  return { ...data.camera, projection: data.content?.view.projection ?? 'perspective', orthoHeight: data.content?.view.orthoHeight ?? 2.8 }
}

/** Pick the authored camera actually displayed by this box. An explicit ID
 * must remain available; the legacy automatic mode may fall back to the box
 * camera when the scene contains no active output camera. */
export function modelBoxCameraTarget(data: Model3DData): ModelSceneCamera | undefined {
  const chosen = data.boxView
  if (chosen?.kind === 'scene-camera') {
    const camera = data.sceneObjects?.objects.find((object): object is ModelSceneCamera => object.kind === 'camera' && object.id === chosen.cameraId)
    if (!camera || camera.renderable === false) throw new Error('The selected 3D box camera is unavailable.')
    return camera
  }
  return chosen?.kind === 'box-camera' ? undefined : activeSceneCamera(data)
}

/** Commit a viewport camera gesture to the source that supplies the 2D box.
 * The authored scene camera retains ID, flags and name; box-camera edits touch
 * only the legacy orbit fields. Callers own Undo and driven-camera checks. */
export function updateModelBoxCamera(data: Model3DData, view: ModelViewCamera): Model3DData {
  if (data.boxView?.kind === 'image' || data.boxView?.kind === 'video') throw new Error('Rendered media has no editable 3D camera.')
  const target = modelBoxCameraTarget(data)
  if (!target) return { ...data, camera: { yaw: view.yaw, pitch: view.pitch, roll: view.roll, distance: view.distance,
    targetX: view.targetX, targetY: view.targetY, targetZ: view.targetZ, fov: view.fov } }
  return updateSceneObject(data, target.id, old => ({ ...old, ...cameraFromView(target.id, view, target.name) }))
}

/** Adapt a boxed rendered-video source to the existing clip-specific media
 * clock. The returned layer is transient, muted, and retains the real layer ID
 * so two boxes using one file have independent decoders and timeline positions. */
export function modelBoxVideoLayer(layer: Layer): Layer | undefined {
  const view = layer.type === 'model3d' ? layer.model3d?.boxView : undefined
  return view?.kind === 'video' ? { ...layer, video: { assetId: view.assetId, muted: true } } : undefined
}

/** Validate only the portable discriminator and identifier shape. Asset and
 * camera availability are checked by media demand/render at use time, since
 * those collections can change independently of this model payload. */
export function assertModelBoxView(view: ModelBoxView): void {
  if (view.kind === 'box-camera') return
  if (view.kind === 'scene-camera' && /^[\w-]{1,100}$/.test(view.cameraId)) return
  if ((view.kind === 'image' || view.kind === 'video') && typeof view.assetId === 'string' && view.assetId.length > 0 && view.assetId.length <= 200) return
  throw new Error('Invalid 3D box view source.')
}
