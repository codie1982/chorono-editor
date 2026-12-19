import type { Asset, Layer } from '../../types'
import { sequenceAssets } from '../render/boxSequence/manifest'
import type { Model3DData } from '../types'
import { assertModelRenderSettings, defaultModelRenderSettings } from '../renderSettings/modelRenderSettings'
import { MAX_MODEL_BOX_SIDE, modelBoxCameraTarget, validModelBoxSize, type ModelBoxSize, type ModelBoxView } from './modelBoxView'

/** The lock only owns source pixels. Ordinary 2D transform, anchor and timeline
 * channels stay independent. Legacy pictures remain free until selected anew. */
export function isModelBoxLocked(layer?: Layer | null): boolean {
  return layer?.type === 'model3d' && !!layer.model3d?.boxView?.freeSize
}

/** Resolve an explicitly selected camera in the source scene before returning
 * integer output pixels. Cameras currently inherit the model render preset.
 * No viewport zoom, device pixel ratio or camera projection enters this size. */
export function modelCameraRenderSize(data: Model3DData): ModelBoxSize {
  if (!modelBoxCameraTarget(data)) throw new Error('Select a scene camera first.')
  const render = data.render ?? defaultModelRenderSettings()
  assertModelRenderSettings(render)
  return { width: render.width, height: render.height }
}

/** Use the decoded frame size when available, then the importer's pixel
 * metadata. Never silently crop or clamp a missing or oversized asset. */
export function modelBoxMediaSize(asset: Asset, decoded?: ModelBoxSize): ModelBoxSize {
  const { width, height } = decoded ?? asset
  const size = { width, height }
  if (!validModelBoxSize(size) || !Number.isInteger(width) || !Number.isInteger(height))
    throw new Error(`Choose media with a known width and height of 1–${MAX_MODEL_BOX_SIDE} px.`)
  return size
}

/** Author the picture and outer rectangle as a single immutable layer edit.
 * Keep the original free dimensions across camera and media changes. Going
 * back to an automatic or free view restores those exact fractional pixels.
 * No change is committed when the target cannot be resolved. */
export function selectModelBoxPicture(layer: Layer, view: ModelBoxView | undefined, assets: readonly Asset[],
  decoded?: (asset: Asset) => ModelBoxSize | undefined): Layer {
  if (layer.type !== 'model3d' || !layer.model3d || layer.instanceOf || !validModelBoxSize(layer.size))
    throw new Error('Choose a 3D source layer with a valid box size.')
  const freeSize = layer.model3d.boxView?.freeSize ?? layer.size
  if (!view || view.kind === 'box-camera') return { ...layer, size: freeSize, model3d: { ...layer.model3d, boxView: view } }
  const model3d = { ...layer.model3d, boxView: { ...view, freeSize: { width: freeSize.width, height: freeSize.height } } }
  if (view.kind === 'scene-camera') return { ...layer, model3d, size: modelCameraRenderSize(model3d) }
  const asset = view.kind === 'sequence' ? sequenceAssets(view, assets).color
    : assets.find(asset => asset.id === view.assetId && asset.type === view.kind)
  if (!asset) throw new Error('This 3D box media is unavailable. Choose another asset.')
  return { ...layer, model3d, size: modelBoxMediaSize(asset, decoded?.(asset)) }
}

/** A detail editor Apply may replace the render preset or remove a camera.
 * Reconcile that change in the same Undo step. Refuse an unrelated raw size
 * patch while the same camera or media owns the placement. */
export function reconcileModelBoxSize(before: Layer, after: Layer): Layer {
  const previous = before.model3d?.boxView, view = after.model3d?.boxView
  if (!previous?.freeSize) return after
  if (!view?.freeSize) return { ...after, size: previous.freeSize }
  if (view.kind === 'scene-camera' && after.model3d?.render !== before.model3d?.render && after.model3d)
    return { ...after, size: modelCameraRenderSize(after.model3d) }
  const sameSource = view.kind === 'scene-camera'
    ? previous.kind === 'scene-camera' && previous.cameraId === view.cameraId
    : previous.kind === view.kind && previous.assetId === view.assetId
  if (sameSource && (before.size?.width !== after.size?.width || before.size?.height !== after.size?.height))
    throw new Error('3D box size is locked. Switch to a free view to resize it.')
  return after
}
