/**
 * Rotation drag math. Pure, framework-free.
 */

export interface Point {
  x: number
  y: number
}

export { wrapAngle180 } from '../../geometry/CoordinateSystem'

/** Angle (degrees) from a pivot to a point, measured with atan2 (0° = +X). */
export function angleDegFromPivot(pivotX: number, pivotY: number, x: number, y: number): number {
  return (Math.atan2(y - pivotY, x - pivotX) * 180) / Math.PI
}

export { rotatePointAroundPivot } from '../../geometry/rotation2d'
