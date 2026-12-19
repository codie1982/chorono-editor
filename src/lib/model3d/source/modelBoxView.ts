import type { Layer } from '../../types'
import type { Model3DData } from '../types'
import type { ModelViewCamera } from '../inspection/types'
import { activeSceneCamera, cameraFromView, updateSceneObject, viewFromCamera, type ModelSceneCamera } from './modelSceneObjects'

/** Source box dimensions in composition pixels, independently of GPU surface resolution. */
export const MAX_MODEL_BOX_SIDE = 4096
export interface ModelBoxSize { width: number; height: number }

/** Free boxes can use fractional composition pixels. Rendered media cannot. */
export function validModelBoxSize(size: Partial<ModelBoxSize> | undefined): size is ModelBoxSize {
  return !!size && typeof size.width === 'number' && typeof size.height === 'number'
    && size.width >= 1 && size.width <= MAX_MODEL_BOX_SIDE && size.height >= 1 && size.height <= MAX_MODEL_BOX_SIDE
}

/** Source shown inside a model layer's 2D rectangle. Undefined preserves the
 * original automatic output-camera behavior for existing projects. Media
 * assets are scene-owned IDs. The optional free size records an explicit
 * resolution lock so opening old projects never resizes a placement. */
export type ModelBoxView =
  | { kind: 'box-camera'; freeSize?: never }
  | { kind: 'scene-camera'; cameraId: string; freeSize?: ModelBoxSize }
  | (import('../render/boxSequence/manifest').SequenceView & { freeSize?: ModelBoxSize })
  | { kind: 'image' | 'video'; assetId: string; freeSize?: ModelBoxSize }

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
  if (data.boxView?.kind === 'image' || data.boxView?.kind === 'video' || data.boxView?.kind === 'sequence') throw new Error('Rendered media has no editable 3D camera.')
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
  if (view.kind === 'box-camera') {
    if (view.freeSize !== undefined) throw new Error('A free view cannot lock the 3D box.')
    return
  }
  if (view.freeSize !== undefined && !validModelBoxSize(view.freeSize)) throw new Error('Invalid 3D box view free dimensions.')
  if (view.kind === 'scene-camera' && /^[\w-]{1,100}$/.test(view.cameraId)) return
  if ((view.kind === 'image' || view.kind === 'video') && typeof view.assetId === 'string' && view.assetId.length > 0 && view.assetId.length <= 200) return
  if (view.kind === 'sequence') {
    const valid = (id: string) => typeof id === 'string' && id.length > 0 && id.length <= 200
    if (valid(view.assetId) && (view.mask === undefined || (view.mask && valid(view.mask.assetId) &&
      ['alpha','mask'].includes(view.mask.pass) && (view.mask.invert === undefined || typeof view.mask.invert === 'boolean')))) return
  }
  throw new Error('Invalid 3D box view source.')
}
