import type { Layer } from '../types'
import { computeMesh2DLocalBounds } from '../geometry/mesh2d'
import { computePathBounds } from '../geometry/computePathBounds'
import { bezierPathToPathDefinition } from '../path/bezierToPathDefinition'
import { computeSplineBounds } from '../spline/geometry/computeSplineBounds'
import { setMesh2DTexture } from '../mesh2d/Mesh2DAuthoring'
import { withFillType } from './paintSource'

/** True for source layers that can display a static image without conversion. */
export function canAssignLayerImage(layer: Layer): boolean {
  if (layer.locked || layer.frozen || layer.instanceOf) return false
  if (layer.type === 'mesh2d') return !!layer.mesh2d
  if (layer.type === 'image') return !!layer.image
  if (layer.type === 'path') return !!layer.path?.closed
  if (layer.type === 'spline') return Object.values(layer.spline?.contours ?? {}).some(contour => contour.closed)
  return layer.type === 'shape' && !!layer.size
}

/** Resolve the active local image slot. Inactive fill data is retained in source
 * for mode switching and does not count as an active use of the image. */
export function assignedLayerImageId(layer: Layer): string | undefined {
  if (layer.type === 'image') return layer.image?.assetId
  if (layer.type === 'mesh2d') return layer.mesh2d?.appearance?.kind === 'texture' ? layer.mesh2d.appearance.textureAssetId : undefined
  return layer.style?.fill?.type === 'image' ? layer.style.fill.image?.assetId || undefined : undefined
}

/** Return the source field owned by the assignment, including inactive image
 * placement, to detect a competing paint edit while an image is imported. */
export function layerImageSlot(layer: Layer): unknown {
  if (layer.type === 'image') return layer.image
  if (layer.type === 'mesh2d') return layer.mesh2d?.appearance
  return layer.style?.fill ?? null
}

/** Borrow intrinsic local dimensions for a new transparent source. World
 * scaling, rotation and viewport zoom never change the image resolution. */
export function layerImageSize(layer: Layer): { width: number; height: number } | null {
  if (layer.mesh2d) return computeMesh2DLocalBounds(layer.mesh2d.geometry)
  if (layer.spline) return computeSplineBounds(layer.spline)
  if (layer.path) return computePathBounds(bezierPathToPathDefinition(layer.path))
  return layer.size ?? null
}

/** Use the native static image slot for this layer type. Geometry, timeline,
 * placement and inactive paint values are kept. The caller validates the
 * referenced asset in the active scene before publishing the new snapshot. */
export function withLayerImage(layer: Layer, assetId: string): Layer {
  if (!canAssignLayerImage(layer)) throw new Error('Choose an editable layer with an image surface.')
  if (layer.type === 'mesh2d') return setMesh2DTexture(layer, assetId)
  if (layer.type === 'image' && layer.image) return { ...layer, image: { ...layer.image, assetId } }
  const fill = withFillType(layer.style?.fill, 'image')
  return { ...layer, style: { ...layer.style, fill: { ...fill, image: { ...fill.image!, assetId } } } }
}
