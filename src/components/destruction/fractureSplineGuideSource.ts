import type { Layer } from '@/lib/types'
import type { SplineContour } from '@/lib/types/spline'

/** List real open contours in the Spline's authored order. Every selectable
 * contour has at least one drawn segment and excludes closed artwork paths. */
export function fractureSplineGuideContours(layer: Layer): readonly SplineContour[] {
  if (layer.type !== 'spline' || !layer.spline) return []
  const spline = layer.spline
  return Object.values(spline.subShapes).flatMap(object => object.contourIds.flatMap(id => {
    const contour = spline.contours[id]
    return contour && !contour.closed && contour.pointIds.length >= 2 && contour.segmentIds.length ? [contour] : []
  }))
}
