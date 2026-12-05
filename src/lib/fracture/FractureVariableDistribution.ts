import { valueNoise1D } from '@/lib/animation/noise/noise'
import { transformBounds } from '@/lib/geometry/boundsMath'
import { Mesh2DSurfaceSampler } from '@/lib/geometry/mesh2d'
import type { FracturePoint2D, FracturePointGuide, FractureRegionFragmentGeometry, FractureSplineGuide, FractureVariableDistribution } from '@/lib/types/fracture'
import type { FractureSourceRegion } from './FractureSourceRegionCompiler'
import { createFractureSplineSizeQuery } from './FractureSplineGuide'
import { SeededRandom } from './SeededRandom'

export const FRACTURE_MIN_SITE_COUNT = 2
export const FRACTURE_MAX_SITE_COUNT = 100
export const FRACTURE_MAX_POINT_GUIDES = 32
export const FRACTURE_MIN_GUIDE_RADIUS_PX = 1
export const FRACTURE_MAX_GUIDE_RADIUS_PX = 100_000
export const FRACTURE_MIN_TARGET_SIZE_PX = 1
export const FRACTURE_MAX_TARGET_SIZE_PX = 100_000
export const FRACTURE_MIN_GUIDE_FALLOFF = 0.25
export const FRACTURE_MAX_GUIDE_FALLOFF = 8
const COUNT_PROBES = 1024
const MAX_SEED_DRAWS_PER_POINT = 4096
const BACKGROUND_CELLS = 4

export type FractureLocalToComposition = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export interface FractureGuideSnapshot {
  readonly helperId: string
  readonly center: FracturePoint2D
}

export interface FractureDistributionSnapshot {
  readonly localToComposition: FractureLocalToComposition
  readonly guides: readonly FractureGuideSnapshot[]
}

export interface FractureDistributionDiagnostics {
  readonly requestedSiteCount: number
  readonly siteCount: number
  readonly fragmentCount: number
  readonly realizedMinSizePx: number
  readonly realizedMedianSizePx: number
  readonly realizedMaxSizePx: number
  readonly warnings: readonly string[]
}

type NormalizedDistribution = Omit<FractureVariableDistribution, 'guides'>
  & { readonly guides: readonly Required<FracturePointGuide>[] }
type CountPlan = Pick<FractureDistributionDiagnostics, 'requestedSiteCount' | 'siteCount'>
type BoundGuide = Required<FracturePointGuide> & { readonly center: FracturePoint2D }

/** Validate portable limits and canonicalize default falloff and guide order.
 * Bounds are tool admission limits. A successfully solved Voronoi cell is not
 * constrained to those exact areas. Duplicate helper IDs are ambiguous. */
export function normalizeFractureVariableDistribution(value: FractureVariableDistribution): NormalizedDistribution {
  if (value?.kind !== 'variable' || value.schemaVersion !== 1
    || (value.sizing !== 'count' && value.sizing !== 'targetSize')
    || !inRange(value.minSizePx, FRACTURE_MIN_TARGET_SIZE_PX, FRACTURE_MAX_TARGET_SIZE_PX)
    || !inRange(value.maxSizePx, value.minSizePx, FRACTURE_MAX_TARGET_SIZE_PX)) {
    throw new Error('Choose valid Variable fracture target sizes with minimum no greater than maximum (1–100,000 local px).')
  }
  if (!Array.isArray(value.guides) || value.guides.length > FRACTURE_MAX_POINT_GUIDES) {
    throw new Error(`Use at most ${FRACTURE_MAX_POINT_GUIDES} Point guides for a Variable fracture.`)
  }
  const ids = new Set<string>()
  const guides = value.guides.map(({ helperId, radiusPx, strength, falloff = 2 }) => {
    if (typeof helperId !== 'string' || !helperId || helperId.length > 128 || ids.has(helperId)) {
      throw new Error('Choose unique Point helpers for the Variable fracture.')
    }
    if (!inRange(radiusPx, FRACTURE_MIN_GUIDE_RADIUS_PX, FRACTURE_MAX_GUIDE_RADIUS_PX)
      || !inRange(strength, 0, 1) || !inRange(falloff, FRACTURE_MIN_GUIDE_FALLOFF, FRACTURE_MAX_GUIDE_FALLOFF)) {
      throw new Error('Point guide radius, strength or falloff is outside its supported range.')
    }
    ids.add(helperId)
    return Object.freeze({ helperId, radiusPx, strength, falloff })
  })
  guides.sort((a, b) => a.helperId < b.helperId ? -1 : a.helperId > b.helperId ? 1 : 0)
  return Object.freeze({ kind: 'variable', schemaVersion: 1, sizing: value.sizing,
    minSizePx: value.minSizePx, maxSizePx: value.maxSizePx, guides: Object.freeze(guides) })
}

/**
 * Deterministic Variable-size Voronoi seed strategy. Uniform candidates are
 * drawn from filled Mesh2D triangles and thinned with probability (Lfloor/L)^2.
 * The local target size L interpolates between max and min by the strongest
 * radial guide influence. Distances apply the fixed source-to-composition
 * affine before measuring radius. With no guides, a seeded, smooth local field
 * varies size across both axes of the source bounds. Source topology remains
 * borrowed and immutable. A conservative lower bound Lfloor avoids wasting
 * proposals on a minimum size that no guide or noise peak can reach. The
 * instance owns one area sampling table and no output or editing state.
 */
export class FractureVariableSeedSampler {
  private readonly surface: Mesh2DSurfaceSampler
  private readonly guides: readonly BoundGuide[]
  private readonly sizeFloor: number
  private readonly noiseYSeed: number
  private readonly splineSize?: ReturnType<typeof createFractureSplineSizeQuery>

  constructor(
    private readonly source: FractureSourceRegion,
    private readonly profile: NormalizedDistribution,
    private readonly snapshot: FractureDistributionSnapshot,
    private readonly seed: number,
    spline?: { readonly profile: FractureSplineGuide; readonly points: readonly FracturePoint2D[] },
  ) {
    this.surface = new Mesh2DSurfaceSampler(source.geometry)
    this.noiseYSeed = (seed ^ 0x5bd1e995) >>> 0
    const centers = new Map(snapshot.guides.map(guide => [guide.helperId, guide.center]))
    this.guides = profile.guides.map(guide => {
      const center = centers.get(guide.helperId)
      if (!center) throw new Error(`Point helper ${guide.helperId} is missing from the fracture snapshot.`)
      return { ...guide, center }
    })
    const backgroundFloor = this.interpolateSize(this.influenceUpperBound())
    this.sizeFloor = spline ? this.splineSizeFloor(backgroundFloor, spline.profile, spline.points) : backgroundFloor
    if (spline) this.splineSize = createFractureSplineSizeQuery(spline.profile, spline.points)
  }

  /** Separate seeded area probes estimate the integral of 1/L² for Size-led
   * mode. The estimate never changes the legacy fixed-count seed stream. */
  count(manualCount: number): CountPlan {
    if (this.profile.sizing === 'count') return { requestedSiteCount: manualCount, siteCount: manualCount }
    const random = new SeededRandom((this.seed ^ 0x72f4283d) >>> 0)
    let densitySum = 0
    for (let index = 0; index < COUNT_PROBES; index++) {
      const size = this.targetSize(this.surface.sample(random.next(), random.next()))
      densitySum += 1 / (size * size)
    }
    const requestedSiteCount = Math.min(Number.MAX_SAFE_INTEGER, Math.round(this.source.areaPx2 * densitySum / COUNT_PROBES))
    const siteCount = Math.max(FRACTURE_MIN_SITE_COUNT, Math.min(FRACTURE_MAX_SITE_COUNT, requestedSiteCount))
    return { requestedSiteCount, siteCount }
  }

  /** Draw at most 4,096 candidates per site from the attempt's random stream.
   * Positions are source-local pixels and retain the legacy minimum separation.
   * Report impossible/sparse inputs explicitly instead of placing outside the
   * source or silently reverting the authored density. */
  seedPoints(count: number, mixedSeed: number): FracturePoint2D[] {
    const random = new SeededRandom(mixedSeed)
    const points: FracturePoint2D[] = []
    const separation = Math.sqrt(this.source.areaPx2 / count) * 1e-4
    for (let index = 0; index < count; index++) {
      let placed = false
      for (let draw = 0; draw < MAX_SEED_DRAWS_PER_POINT; draw++) {
        const point = this.surface.sample(random.next(), random.next())
        const ratio = this.sizeFloor / this.targetSize(point)
        if (random.next() < Math.min(1, ratio * ratio)
          && points.every(peer => Math.hypot(peer.x - point.x, peer.y - point.y) > separation)) {
          points.push(point)
          placed = true
          break
        }
      }
      if (!placed) throw new Error('Variable seed placement reached its limit. Try fewer fragments or a narrower target size range.')
    }
    return points
  }

  /** Convert local position to a local equivalent square side target. A
   * profile with no Point guides uses two independent smooth noise axes. */
  targetSize(point: FracturePoint2D): number {
    const backgroundSize = this.backgroundTargetSize(point)
    if (!this.splineSize) return backgroundSize
    const [a, b, c, d, e, f] = this.snapshot.localToComposition
    return this.splineSize({ x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f }, backgroundSize)
  }

  /** Seed size before applying the optional open Spline's radial fade. */
  private backgroundTargetSize(point: FracturePoint2D): number {
    if (!this.guides.length) {
      const bounds = this.source.boundsPx
      const x = noiseCoordinate(point.x, bounds.minX, bounds.maxX)
      const y = noiseCoordinate(point.y, bounds.minY, bounds.maxY)
      return this.interpolateSize((valueNoise1D(x, this.seed) + valueNoise1D(y, this.noiseYSeed)) / 2)
    }
    const [a, b, c, d, e, f] = this.snapshot.localToComposition
    const x = a * point.x + c * point.y + e
    const y = b * point.x + d * point.y + f
    let influence = 0
    for (const guide of this.guides) {
      influence = Math.max(influence, guideInfluence(guide, Math.hypot(x - guide.center.x, y - guide.center.y)))
    }
    return this.interpolateSize(influence)
  }

  /** A bound on the strongest influence anywhere on the source. The
   * transformed bounding box contains the region, so its distance from a
   * guide is never greater than the distance to any actual sample. */
  private influenceUpperBound(): number {
    if (!this.guides.length) return (noiseUpperBound(this.seed) + noiseUpperBound(this.noiseYSeed)) / 2
    const box = this.compositionBounds()
    let influence = 0
    for (const guide of this.guides) {
      const { x, y } = guide.center
      const dx = Math.max(0, box.x - x, x - (box.x + box.width))
      const dy = Math.max(0, box.y - y, y - (box.y + box.height))
      influence = Math.max(influence, guideInfluence(guide, Math.hypot(dx, dy)))
    }
    return influence
  }

  /** A guide's bounding box gives a lower bound on its distance to the
   * source. An unreachable small endpoint should not exhaust the draw budget. */
  private splineSizeFloor(background: number, guide: FractureSplineGuide, points: readonly FracturePoint2D[]): number {
    const source = this.compositionBounds()
    const guideMinX = Math.min(...points.map(point => point.x)), guideMaxX = Math.max(...points.map(point => point.x))
    const guideMinY = Math.min(...points.map(point => point.y)), guideMaxY = Math.max(...points.map(point => point.y))
    const dx = Math.max(0, source.x - guideMaxX, guideMinX - source.x - source.width)
    const dy = Math.max(0, source.y - guideMaxY, guideMinY - source.y - source.height)
    const influence = Math.max(0, 1 - Math.hypot(dx, dy) / guide.influenceWidthPx) ** 2
    const nearMinimum = Math.min(background, guide.startSizePx, guide.endSizePx)
    return background + (nearMinimum - background) * influence
  }

  /** Conservative composition-space envelope of the source-local region. */
  private compositionBounds() {
    const { minX, minY, maxX, maxY } = this.source.boundsPx
    const [a, b, c, d, e, f] = this.snapshot.localToComposition
    return transformBounds({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, { a, b, c, d, e, f })
  }

  /** Linear interpolation of source-local equivalent side length in pixels. */
  private interpolateSize(influence: number): number {
    return this.profile.maxSizePx - (this.profile.maxSizePx - this.profile.minSizePx) * influence
  }
}

/** A compact, monotone radial response in composition pixels. */
function guideInfluence(guide: BoundGuide, distance: number): number {
  return guide.strength * Math.max(0, 1 - distance / guide.radiusPx) ** guide.falloff
}

/** Hold tiny barycentric roundoff at the supported lattice endpoints. */
function noiseCoordinate(value: number, min: number, max: number): number {
  return Math.max(0, Math.min(BACKGROUND_CELLS, BACKGROUND_CELLS * (value - min) / (max - min)))
}

/** Smoothstep keeps each noise cell inside its two end values. */
function noiseUpperBound(seed: number): number {
  let bound = 0
  for (let cell = 0; cell <= BACKGROUND_CELLS; cell++) bound = Math.max(bound, valueNoise1D(cell, seed))
  return bound
}

/** Measure the square-root of piece area in local px, including disconnected
 * cells' individual components. The count × area check is a necessary
 * feasibility condition. Actual distributions still depend on the shape. */
export function measureFractureDistribution(
  profile: FractureVariableDistribution, count: CountPlan, sourceAreaPx2: number,
  fragments: readonly FractureRegionFragmentGeometry[],
): FractureDistributionDiagnostics {
  const sizes = fragments.map(fragment => Math.sqrt(fragment.areaPx2)).sort((a, b) => a - b)
  const min = sizes[0], max = sizes[sizes.length - 1]
  const median = (sizes[Math.floor((sizes.length - 1) / 2)] + sizes[Math.floor(sizes.length / 2)]) / 2
  const warnings: string[] = []
  if (count.requestedSiteCount !== count.siteCount) {
    warnings.push(`Estimated ${count.requestedSiteCount} sites; geometry limit uses ${count.siteCount} (${FRACTURE_MIN_SITE_COUNT}–${FRACTURE_MAX_SITE_COUNT}).`)
  }
  const meanSize = Math.sqrt(sourceAreaPx2 / fragments.length)
  if (meanSize < profile.minSizePx || meanSize > profile.maxSizePx) {
    warnings.push('Source area and realized fragment count cannot fit every piece into the target size range.')
  } else if (min < profile.minSizePx || max > profile.maxSizePx) {
    warnings.push('Some realized pieces fall outside the target size range.')
  }
  return Object.freeze({ ...count, fragmentCount: fragments.length, realizedMinSizePx: min,
    realizedMedianSizePx: median, realizedMaxSizePx: max, warnings: Object.freeze(warnings) })
}

/** Inclusive finite numerical admission in the displayed units. */
function inRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max
}
