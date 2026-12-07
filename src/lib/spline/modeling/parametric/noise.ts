import type { SplinePathData } from '../../../types/spline'
import { signedNoise1D } from '../../../animation/noise/noise'
import { SplineArcSampler } from './SplineArcSampler'
import { contourArcStops, replaceWithPolylines, samplingSelection } from './polyline'
import { displaceSplineEdges, splineDisplacementSeed } from './displaceEdges'

export interface SplineNoiseOptions {
  amplitudePx: number
  scalePx: number
  seed: number
  preserveCorners: boolean
  preserveEndpoints: boolean
  segmentIds: readonly string[]
}

/** Sample seeded smooth value noise along layer-local arc distance, offsetting
 * the path in its normal direction. Closed Object contours wrap the noise at
 * the seam; individual edges always pin endpoints to join unmodified edges.
 * Output uses connected polylines with the shared vertex and boundary budgets. */
export function noiseSplineObjects(data: SplinePathData, objectIds: readonly string[],
  { amplitudePx, scalePx, seed, preserveCorners, preserveEndpoints, segmentIds }: SplineNoiseOptions): SplinePathData {
  if (!amplitudePx) return data
  const spacing = scalePx / 4
  if (segmentIds.length) return displaceSplineEdges(data, segmentIds, spacing, seed, 'Noise',
    (distance, _, salt) => amplitudePx * signedNoise1D(distance / scalePx, salt))
  const selection = samplingSelection(data, objectIds), sharp = preserveCorners ? selection.sharp : new Set<string>()
  const replacements = selection.contourIds.map(contourId => {
    const contour = data.contours[contourId]
    const sampler = new SplineArcSampler(data, contourId, .25, selection.budget)
    const salt = splineDisplacementSeed(contourId, seed)
    const stops = contourArcStops(data, contourId, sampler, spacing, sharp)
    if (contour.closed) stops.pop()
    const vertices = stops.map(({ id, distance }) => {
      if (++selection.budget.vertices > 8192) throw new Error('Noise vertex budget exceeded. Increase scale.')
      const point = sampler.pointAt(distance)
      if (id && (sharp.has(id) || !contour.closed && preserveEndpoints && (distance === 0 || distance === sampler.length)))
        return { ...point, id }
      const progress = contour.closed ? distance / sampler.length : 0
      const noise = signedNoise1D(distance / scalePx, salt)
      const wrap = contour.closed ? signedNoise1D((distance - sampler.length) / scalePx, salt) : 0
      const offset = amplitudePx * (noise * (1 - progress) + wrap * progress)
      const normal = sampler.normalAt(distance)
      return { x: point.x + normal.x * offset, y: point.y + normal.y * offset, id }
    })
    return { contourId, vertices }
  })
  return replaceWithPolylines(data, objectIds, replacements, 'Noise')
}
