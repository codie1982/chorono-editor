import type { ChronoScene, Layer } from '@/lib/types'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { detailDrivenReason } from '@/lib/editor/detail/detailAdapters'

/** Publish only the selected box picture and its source dimensions. The dock
 * and Quick Appearance can present evaluated layers. Neither may write the
 * evaluated frame back to the source or synthesize Auto Key channels. */
export function modelBoxPictureCommand(scene: ChronoScene, layer: Layer, next: Layer) {
  if (!layer.model3d || !next.model3d || layer.id !== next.id || layer.instanceOf || layer.hidden || layer.locked || layer.frozen
    || !scene.layers.includes(layer)) throw new Error('Select an editable 3D source layer.')
  if (next.model3d.boxView?.freeSize) {
    const reason = detailDrivenReason(scene, layer, 'size.width') ?? detailDrivenReason(scene, layer, 'size.height')
    if (reason) throw new Error('Box dimensions are driven. ' + reason)
  }
  return makeUpdateLayerCmd(layer.id, { size: next.size, model3d: { ...layer.model3d, boxView: next.model3d.boxView } }, layer)
}
