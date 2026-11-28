import { Curve3DSampler } from '../spline/Curve3DSampler'
import { nativeShapeCurve, type NativeShapeObject } from './nativeShapeSource'

/** Snapshot exact local XY cubic controls into a surface-generator profile.
 * Preserve the requested metre tolerance when it fits the existing256-point
 * profile budget; otherwise double it, up to the generator's0.1m limit. Return
 * the explicit changed tolerance with the source so the inspector and portable
 * recipe show the approximation. No Shape, controls or old caller is mutated.
 * Excessive geometry fails rather than truncating or silently dropping points. */
export function nativeShapeProfileSnapshot(shape: NativeShapeObject, requestedTolerance: number) {
  const curve = nativeShapeCurve(shape)
  if (!Number.isFinite(requestedTolerance) || requestedTolerance < 1e-6 || requestedTolerance > .1) throw new Error('Invalid Shape profile tolerance.')
  let tolerance = requestedTolerance
  for (;;) {
    const sampler = new Curve3DSampler(curve, tolerance)
    try { sampler.flattened(); return { profile: [curve], tolerance } }
    catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('Profile exceeds256')) throw error
      if (tolerance >= .1) throw new Error('Shape profile exceeds256 samples at the maximum0.1m tolerance. Use a smaller Shape.')
      tolerance = Math.min(.1, tolerance * 2)
    }
  }
}
