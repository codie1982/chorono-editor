/** Explicit tuple dimensions for shared numerical code; legacy Vec2 objects are unchanged. */
export type SpatialVector = readonly [number, number] | readonly [number, number, number]

/** Reject dimension mismatches instead of silently discarding a third component. */
function matching(a: SpatialVector, b: SpatialVector): void {
  if (a.length !== b.length) throw new Error('Spatial vector dimensions differ')
}
/** Owned sum in the inputs' shared coordinate space and units. */
export function spatialAdd(a: SpatialVector, b: SpatialVector): SpatialVector {
  matching(a, b)
  return a.length === 2 ? [a[0] + b[0], a[1] + b[1]] : [a[0] + b[0], a[1] + b[1], a[2] + b[2]!]
}
/** Owned difference in the inputs' shared coordinate space and units. */
export function spatialSubtract(a: SpatialVector, b: SpatialVector): SpatialVector {
  matching(a, b)
  return a.length === 2 ? [a[0] - b[0], a[1] - b[1]] : [a[0] - b[0], a[1] - b[1], a[2] - b[2]!]
}
/** Scalar multiplication preserves dimension; the caller owns physical unit conversion. */
export function spatialScale(a: SpatialVector, scale: number): SpatialVector {
  return a.length === 2 ? [a[0] * scale, a[1] * scale] : [a[0] * scale, a[1] * scale, a[2] * scale]
}
/** Dot product of dimension-matched inputs; no coordinate transformation is implied. */
export function spatialDot(a: SpatialVector, b: SpatialVector): number {
  matching(a, b)
  return a[0] * b[0] + a[1] * b[1] + (a.length === 3 ? a[2] * b[2]! : 0)
}
/** Euclidean magnitude, with stable hypot scaling for finite components. */
export function spatialLength(a: SpatialVector): number { return Math.hypot(...a) }
/** Unit direction; zero/non-finite length is a diagnostic, never an invented normal. */
export function spatialNormalize(a: SpatialVector): SpatialVector {
  const length = spatialLength(a)
  if (!Number.isFinite(length) || length === 0) throw new Error('Cannot normalize a degenerate spatial vector')
  return spatialScale(a, 1 / length)
}
/** Affine interpolation/extrapolation of matching tuples; factor is dimensionless. */
export function spatialLerp(a: SpatialVector, b: SpatialVector, factor: number): SpatialVector {
  return spatialAdd(a, spatialScale(spatialSubtract(b, a), factor))
}
