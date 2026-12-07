import type { ChronoScene, Layer } from '../../types'
import type { SplinePathData, RectSplineParams } from '../../types/spline'
import { computeSplineBounds, transformSplineData } from '../../spline'
import { segmentControls } from '../../spline/corners/segmentGeometry'
import { markEditedSubShapes } from '../../spline/topology'
import { bezierLengthTable } from '../../geometry/bezier/arcLength'
import { Matrix2D } from '../../geometry/Matrix2D'
import { resolvePlanarLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { defaultViewportCalibration, pixelsPerUnit, type MeasurementUnit } from '../../geometry/guides/ViewportMeasurement'
import { splineEditCommand } from './editCommand'

type Dimension = 'radius' | 'width' | 'height' | 'segmentLength'
export interface SplineDimensionValue {
  dimension: Dimension
  segmentId?: string
  value: number
  unit?: MeasurementUnit
  timeMs?: number
}

/** Inspect the same world-space lengths that the editing command uses.
 * Circle radius is along the source-local X axis, including the evaluated
 * affine. Segment length uses the existing bounded Bézier arc-length table. */
export function splineDimensions(spline: SplinePathData, world: Matrix2D, segmentId?: string) {
  const bounds = computeSplineBounds(spline)
  if (!bounds) return null
  const origin = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
  const [object, extra] = Object.values(spline.subShapes)
  if (segmentId !== undefined) {
    const points = segmentControls(spline, segmentId), segment = spline.segments[segmentId]
    if (points.length < 2 || !segment) return null
    const length = bezierLengthTable(points.map(point => world.applyToPoint(point))).length
    return { origin: points[0], bounds, ids: [segment.fromPointId, segment.toPointId], values: { segmentLength: length } }
  }
  if (!object || extra || object.editable || !['circle', 'rectangle'].includes(object.kind)) return null
  const horizontal = world.applyToVector({ x: bounds.width, y: 0 }), vertical = world.applyToVector({ x: 0, y: bounds.height })
  const width = Math.hypot(horizontal.x, horizontal.y), height = Math.hypot(vertical.x, vertical.y)
  const values = object.kind === 'circle' ? { radius: width / 2 } : { width, height }
  return { origin, bounds, ids: Object.keys(spline.points), object, values }
}

/** Resize a generated primitive around its center, or scale one segment about
 * its start (other connected segments keep shared endpoints and handles).
 * Values use explicit or calibrated units at composition time. Owned/locked
 * geometry fails before source mutation, and original IDs survive Undo. */
export function makeSplineDimensionCmd(scene: ChronoScene, layerId: string, input: SplineDimensionValue,
  displayed?: { layer: Layer; world: Matrix2D }) {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer?.spline || (displayed && displayed.layer.spline !== layer.spline)) throw new Error('Spline source changed.')
  if (layer.modifierStack?.modifiers.some(modifier => modifier.enabled)) throw new Error('Disable spline modifiers before editing its dimensions.')
  const timeMs = input.timeMs ?? 0
  if (!Number.isFinite(timeMs) || timeMs < 0 || !Number.isFinite(input.value) || input.value <= 0 ||
      (input.unit !== undefined && !['px', 'cm', 'in'].includes(input.unit))) throw new Error('Use positive finite dimensions and a valid unit.')
  if ((input.dimension === 'segmentLength') !== (input.segmentId !== undefined)) throw new Error('Segment length requires exactly one segment ID.')
  const calibration = scene.editorGuides?.calibration ?? defaultViewportCalibration
  const pixelValue = input.value * pixelsPerUnit({ ...calibration, unit: input.unit ?? calibration.unit })
  const world = displayed?.world ?? resolvePlanarLayerWorldMatrix(layer, scene, timeMs)
  const info = splineDimensions(layer.spline, world, input.segmentId)
  const length = (info?.values as Partial<Record<Dimension, number>> | undefined)?.[input.dimension]
  if (!info || length === undefined || !Number.isFinite(length) || length <= 1e-6) throw new Error('This spline dimension is unavailable.')
  if (!Number.isFinite(pixelValue) || pixelValue > 10_000_000) throw new Error('Spline dimension exceeds the authoring limit.')
  const ratio = pixelValue / length
  const x = input.dimension === 'height' ? 1 : ratio, y = input.dimension === 'width' ? 1 : ratio
  const pivot = info.origin
  return splineEditCommand(scene, layerId, { kind: 'dimension', ids: info.ids }, before => {
    const next = transformSplineData(before, Matrix2D.translation(pivot.x, pivot.y).scale(x, y).translate(-pivot.x, -pivot.y),
      input.segmentId ? new Set(info.ids) : undefined)
    const object = info.object
    const params = object?.generatorParams as RectSplineParams | undefined
    if (!object || (object.kind === 'rectangle' && params?.cornerMode && params.cornerMode !== 'sharp'))
      return markEditedSubShapes(before, next)
    const generatorParams = object.kind === 'circle' ? { radius: info.bounds.width * x / 2 }
      : { ...params, width: info.bounds.width * x, height: info.bounds.height * y }
    return { ...next, subShapes: { ...next.subShapes, [object.id]: { ...object, generatorParams } } }
  }, 'Set spline dimension')
}
