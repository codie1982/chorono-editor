import { Matrix2D } from '../../geometry/Matrix2D'
import { layerTransformMatrix } from '../../geometry/layerTransformMatrix'
import type { LayeredImageDocument } from './types'
/** Resolve validated layer-local→document affine, including group ancestry.
 * Mask ink uses its own affine; unlinked masks are in the layer's parent space.
 * Caller owns the returned immutable Matrix2D. Singular inputs throw. */
export function imageLayerMatrix(document:LayeredImageDocument,id:string,mask=false):Matrix2D {
  const layer=document.layers.find(l=>l.id===id);if(!layer)throw new Error('Layer is missing.')
  const parent=layer.parentId?imageLayerMatrix(document,layer.parentId):Matrix2D.identity()
  const local=layerTransformMatrix(layer.transform)
  return mask&&layer.mask?parent.multiply(layer.mask.linked?local:Matrix2D.identity()).multiply(new Matrix2D(...layer.mask.matrix)):parent.multiply(local)
}
