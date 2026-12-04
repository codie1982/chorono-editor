import type { Vec2 } from '../../types'

/** Validates pointer inputs before calculating composition-pixel dimensions. */
export function assertPlacementCoordinates(start: Vec2, end: Vec2): void {
  if (![start.x, start.y, end.x, end.y].every(Number.isFinite)) {
    throw new Error('Placement requires finite composition coordinates')
  }
}

/** Rejects subtraction or addition overflow before any geometry is generated. */
export function assertPlacementDimensions(x: number, y: number, width: number, height: number): void {
  if (![x, y, x + width, y + height].every(Number.isFinite) || !positiveDimension(width) || !positiveDimension(height)) {
    throw new Error('Placement dimensions overflowed')
  }
}

/** Normalizes a closed placement rectangle with its pressed corner fixed.
 * Coordinates are composition pixels. Drag extents are at least one pixel,
 * while a click places the original dimensions at the pressed corner.
 */
export function closedPlacementBox(start: Vec2, end: Vec2, original: { width: number; height: number },
  useDefaultSize = false, square = false) {
  const dx = end.x - start.x, dy = end.y - start.y
  let width = original.width, height = original.height
  if (!useDefaultSize) {
    width = Math.max(1, Math.abs(dx))
    height = Math.max(1, Math.abs(dy))
    if (square) width = height = Math.max(width, height)
  }
  const x = !useDefaultSize && dx < 0 ? start.x - width : start.x
  const y = !useDefaultSize && dy < 0 ? start.y - height : start.y
  assertPlacementDimensions(x, y, width, height)
  return { x, y, width, height }
}

/** Primitive and grid sizes use positive finite composition pixels. */
export function positiveDimension(value: number): boolean {
  return Number.isFinite(value) && value > 0
}
