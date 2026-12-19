import { constrainAxisDelta, transformAxisFrame, type TransformSpace } from '../../canvas/math/transformAxes'
import { Matrix2D } from '../Matrix2D'
import type { Vec2 } from '../CoordinateSystem'
import type { ViewportHelper } from './ViewportMeasurement'
import { lineMeasures } from './measurementGeometry'

export type HelperPivotMode = 'active' | 'individual' | 'selectionCenter'
export type HelperAxis = 'x' | 'y' | null
export type HelperOperation = 'move' | 'rotate' | 'scale'

/** Boxes and collision surfaces are axis-aligned. Rotating a diagonal would
 * silently change their dimensions, so no rotation handle is available. */
export function helperSupports(row: ViewportHelper, operation: HelperOperation) {
  if (row.locked || row.hidden || row.link || (row.lengthLocked && operation === 'scale')) return false
  if (operation === 'move') return true
  if (row.kind === 'point') return false
  return operation === 'scale' || !['box', 'ground', 'collider', 'ellipse'].includes(row.kind)
}

/** Circle center, force origin, angle vertex, segment/box center or Point. */
export function helperPivot(row: ViewportHelper): Vec2 {
  const [a, b] = row.points
  if (row.kind === 'angle') return b
  if (!b || ['circle', 'radius', 'diameter', 'gravity', 'wind', 'ellipse', 'polygon'].includes(row.kind)) return a
  if (row.kind === 'triangle') return { x: (a.x + b.x + row.points[2].x) / 3, y: (a.y + b.y + row.points[2].y) / 3 }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/** Capture a fixed world pivot and normalized orthogonal frame at drag start. */
export function helperFrame(rows: readonly ViewportHelper[], space: TransformSpace, mode: HelperPivotMode) {
  const active = rows[rows.length - 1], [a, b] = active.points
  const heading = b && helperSupports(active, 'rotate') ? lineMeasures(a, b).angle : 0
  const points = rows.map(helperPivot), x = points.map(p => p.x), y = points.map(p => p.y)
  const pivot = mode === 'selectionCenter' ? { x: (Math.min(...x) + Math.max(...x)) / 2, y: (Math.min(...y) + Math.max(...y)) / 2 }
    : helperPivot(active)
  return { pivot, axes: transformAxisFrame(space, Matrix2D.rotation(heading)) }
}

/** Keep the selected screen axis through the snap correction in composition
 * pixels. Reprojecting the correction prevents an unrelated guide changing Y. */
export function helperMove(frame: ReturnType<typeof helperFrame>, axis: HelperAxis, shift: boolean,
  delta: Vec2, snap: (point: Vec2) => Vec2): Vec2 {
  const { pivot, axes } = frame
  const locked = constrainAxisDelta(delta, axis, shift, axes)
  const target = snap({ x: pivot.x + locked.dx, y: pivot.y + locked.dy })
  const { dx, dy } = constrainAxisDelta({ x: target.x - pivot.x, y: target.y - pivot.y }, locked.axis, false, axes)
  return { x: dx, y: dy }
}

/** Rotate or scale authored points around individual or common pivots.
 * Angles use screen degrees and the scale factor must be positive and finite.
 * Rigid circles and radius records always use a uniform scale. */
export function transformHelper(row: ViewportHelper, frame: ReturnType<typeof helperFrame>, individual: boolean,
  operation: 'rotate' | 'scale', value: number, axis: HelperAxis): ViewportHelper {
  if (!helperSupports(row, operation) || !Number.isFinite(value) || (operation === 'scale' && value <= 0)) return row
  const pivot = individual ? helperPivot(row) : frame.pivot
  const uniform = ['circle', 'radius', 'diameter', 'polygon'].includes(row.kind)
  const local = operation === 'rotate' ? Matrix2D.rotation(value) :
    Matrix2D.scale(!uniform && axis === 'y' ? 1 : value, !uniform && axis === 'x' ? 1 : value)
  const matrix = Matrix2D.translation(pivot.x, pivot.y).multiply(frame.axes).multiply(local).multiply(frame.axes.invert())
    .translate(-pivot.x, -pivot.y)
  return { ...row, points: row.points.map(p => matrix.applyToPoint(p)) }
}
