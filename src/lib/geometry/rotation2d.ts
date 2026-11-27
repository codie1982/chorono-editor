/** Rotate a point around a pivot by `deltaDeg` degrees. */
export function rotatePointAroundPivot(
  x: number, y: number,
  pivotX: number, pivotY: number,
  deltaDeg: number,
): { x: number; y: number } {
  const rad = (deltaDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const ox = x - pivotX
  const oy = y - pivotY
  return {
    x: pivotX + ox * cos - oy * sin,
    y: pivotY + ox * sin + oy * cos,
  }
}
