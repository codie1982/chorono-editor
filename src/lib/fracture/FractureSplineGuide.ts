import { flattenPathContours } from '@/lib/geometry/flattenPathContours'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'
import { transformSplineData } from '@/lib/spline/geometry/transformSplineData'
import { noiseSplineObjects } from '@/lib/spline/modeling/parametric/noise'
import { splineToPathDefinition } from '@/lib/spline/splineToPath'
import { retainSplineContours } from '@/lib/spline/topology/records'
import type { FracturePoint2D, FractureSplineGuide } from '@/lib/types/fracture'
import type { SplinePathData } from '@/lib/types/spline'

const FLATTEN_TOLERANCE_PX = .25
const MAX_GUIDE_VERTICES = 2048

export interface FractureSplineGuideSnapshot {
  readonly mode: FractureSplineGuide['mode']
  /** Owned finite polyline in composition pixels, in authored direction. */
  readonly points: readonly FracturePoint2D[]
}

/** Validate the persisted tool profile. An omitted and a zero-amplitude Noise
 * setting have the same source identity. Reverse only affects seed direction. */
export function normalizeFractureSplineGuide(guide: FractureSplineGuide): FractureSplineGuide {
  const bounded = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max
  if (guide?.schemaVersion !== 1 || typeof guide.layerId !== 'string' || !guide.layerId || guide.layerId.length > 128
    || typeof guide.contourId !== 'string' || !guide.contourId || guide.contourId.length > 128
    || (guide.mode !== 'density' && guide.mode !== 'cut') || typeof guide.reverse !== 'boolean'
    || !bounded(guide.startSizePx, 1, 100_000) || !bounded(guide.endSizePx, 1, 100_000)
    || !bounded(guide.influenceWidthPx, 1, 100_000)) throw new Error('Choose a valid open Spline guide and target sizes.')
  const noise = guide.noise
  if (noise && (!bounded(noise.amplitudePx, 0, 100_000) || !bounded(noise.frequency, .01, 100)
    || !Number.isSafeInteger(noise.seed) || !bounded(noise.seed, 0, 0xffffffff))) throw new Error('Choose valid Spline guide Noise settings.')
  return {
    schemaVersion: 1, layerId: guide.layerId, contourId: guide.contourId, mode: guide.mode,
    startSizePx: guide.mode === 'cut' ? 1 : guide.startSizePx, endSizePx: guide.mode === 'cut' ? 1 : guide.endSizePx,
    influenceWidthPx: guide.mode === 'cut' ? 1 : guide.influenceWidthPx,
    reverse: guide.mode === 'density' && guide.reverse,
    ...(noise?.amplitudePx ? { noise: { amplitudePx: noise.amplitudePx, frequency: noise.frequency, seed: noise.seed } } : {}),
  }
}

/** Sample one open contour using existing spline conversion and Noise. World
 * transformation precedes flattening and Noise, so tolerance and displacement
 * are composition-pixel quantities even under anisotropic layer scaling.
 * Exact authored endpoints and geometric corners are pinned by Noise. */
export function prepareFractureSplinePolyline(data: SplinePathData, layerToComposition: Matrix2D,
  guide: FractureSplineGuide,
): FractureSplineGuideSnapshot {
  const contour = data.contours[guide.contourId]
  if (!contour || contour.closed || !contour.segmentIds.length) throw new Error('Select an open Spline contour with edges.')
  const isolated = retainSplineContours(data, { [contour.id]: contour })
  const world = transformSplineData(isolated, layerToComposition)
  const noise = guide.noise
  const prepared = noise ? noiseSplineObjects(world, Object.keys(world.subShapes), {
    amplitudePx: noise.amplitudePx, scalePx: 100 / noise.frequency, seed: noise.seed,
    preserveEndpoints: true, preserveCorners: true, segmentIds: [],
  }) : world
  const maxVertices = guide.mode === 'cut' ? 1024 : MAX_GUIDE_VERTICES
  const [path] = flattenPathContours(splineToPathDefinition(prepared), FLATTEN_TOLERANCE_PX, maxVertices, 1,
    { label: 'Fracture Spline guide' })
  return { mode: guide.mode, points: path.points }
}

/** Lookup nearest-point arc progress in a single composition-space contour.
 * Prefix lengths are prepared once and borrowed by the returned query during
 * seed sampling. Ties use authored segment order. Direction reversal changes
 * only the interpolated density values and leaves the physical polyline intact. */
export function createFractureSplineSizeQuery(guide: FractureSplineGuide, points: readonly FracturePoint2D[]) {
  const lengths = points.map((point, i) => i === 0 ? 0 : Math.hypot(point.x - points[i - 1].x, point.y - points[i - 1].y))
  const ends: number[] = []
  let length = 0
  lengths.forEach(value => { length += value; ends.push(length) })
  if (!Number.isFinite(length) || length <= 0) throw new Error('The open Spline guide has no measurable length.')
  return (point: FracturePoint2D, backgroundSizePx: number): number => {
    let distanceSquared = guide.influenceWidthPx * guide.influenceWidthPx
    let progress: number | undefined
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      const projection = distToSegmentSq(point.x, point.y, a.x, a.y, b.x, b.y)
      if (projection.dSq >= distanceSquared) continue
      distanceSquared = projection.dSq
      progress = (ends[i - 1] + lengths[i] * projection.t) / length
    }
    if (progress === undefined) return backgroundSizePx
    const along = guide.reverse ? 1 - progress : progress
    const local = guide.startSizePx + (guide.endSizePx - guide.startSizePx) * along
    const influence = (1 - Math.sqrt(distanceSquared) / guide.influenceWidthPx) ** 2
    return backgroundSizePx + (local - backgroundSizePx) * influence
  }
}
