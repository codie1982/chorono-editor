import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { Mesh2DSurfaceSampler } from '@/lib/geometry/mesh2d'
import type { FractureBounds2D, FracturePattern, FracturePoint2D } from '@/lib/types/fracture'
import type { FractureSourceRegion } from './FractureSourceRegionCompiler'
import { boundedVoronoiHalfPlaneCell } from './FractureVoronoiCells'
import { SeededRandom } from './SeededRandom'

const MAX_WOOD_SITE_DRAWS = 4096

export interface FracturePatternCell {
  readonly shell: readonly FracturePoint2D[]
  readonly site?: FracturePoint2D
}

/**
 * Enumerate bounded convex cells for an admitted profile in source-local pixels.
 * These detached polygons own no material or UV data. Occupancy and source
 * connectivity are handled by the shared clipping path. Rectangular and
 * radial cells share precomputed boundary coordinates to tile exactly.
 */
export function fracturePatternCells(source: FractureSourceRegion, pattern: FracturePattern,
  seed: number, centerLocal?: FracturePoint2D,
): readonly FracturePatternCell[] {
  switch (pattern.kind) {
    case 'grid':
    case 'brick':
      return axisCells(source, pattern.rows, pattern.columns, pattern.angleDeg, pattern.kind === 'brick')
    case 'angled':
      // Pattern rectangles split perpendicular to local X, so +90° turns
      // the visible cut to the requested heading rather than its normal.
      return axisCells(source, 1, pattern.bands, pattern.angleDeg + 90, false)
    case 'wood':
      return woodCells(source, pattern.count, pattern.angleDeg, pattern.stretch, seed)
    case 'glass':
      if (pattern.center && !centerLocal) throw new Error('Resolve the bound Glass center Point before previewing.')
      return glassCells(source.boundsPx, centerLocal ?? source.centroidPx, pattern.spokes, pattern.angleDeg)
    default:
      throw new Error('Unsupported fracture pattern.')
  }
}

/** One source-centered rotated tiling. Odd Brick rows retain clipped half
 * blocks at both ends, rather than shrinking the other row widths. */
function axisCells(source: FractureSourceRegion, rows: number, columns: number,
  angle: number, brick: boolean,
): FracturePatternCell[] {
  const fromPattern = patternSpace(source.boundsPx, angle)
  const bounds = projectedSourceBounds(source, fromPattern.invert())
  const xEdges = divisions(bounds.minX, bounds.maxX, columns)
  const yEdges = divisions(bounds.minY, bounds.maxY, rows)
  const brickEdges = brick ? [bounds.minX, ...xEdges.slice(0, -1).map((x, i) =>
    x + (xEdges[i + 1] - x) / 2), bounds.maxX] : xEdges
  const regular = layoutVertices(xEdges, yEdges, fromPattern)
  const shifted = brick ? layoutVertices(brickEdges, yEdges, fromPattern) : regular
  const cells: FracturePatternCell[] = []
  for (let row = 0; row < rows; row++) {
    const vertices = brick && row % 2 ? shifted : regular
    const top = vertices[row], bottom = vertices[row + 1]
    for (let column = 0; column < top.length - 1; column++) {
      cells.push({ shell: [top[column], top[column + 1], bottom[column + 1], bottom[column]] })
    }
  }
  return cells
}

/** Measure actual projected source vertices; a rotated curved outline does
 * not inherit extra empty corners from its unrotated bounding rectangle. */
function projectedSourceBounds(source: FractureSourceRegion, toPattern: Matrix2D): FractureBounds2D {
  const { positions } = source.geometry
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (let i = 0; i < positions.length; i += 2) {
    const { x, y } = toPattern.applyToPoint({ x: positions[i], y: positions[i + 1] })
    minX = Math.min(minX, x); maxX = Math.max(maxX, x)
    minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  return { minX, minY, maxX, maxY }
}

/** Equally spaced axis edges with the authored min and max endpoints exact. */
function divisions(min: number, max: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => i === count ? max : min + (max - min) * i / count)
}

/** Borrow matching boundary coordinates for every cell in this grid. */
function layoutVertices(xs: readonly number[], ys: readonly number[], fromPattern: Matrix2D): FracturePoint2D[][] {
  return ys.map(y => xs.map(x => fromPattern.applyToPoint({ x, y })))
}

/**
 * Build seeded Wood cells under the anisotropic distance
 * d² = (grainDistance/stretch)² + crossGrainDistance². Sample sites inside
 * the actual source triangles. Intersect the exact metric bisectors and
 * transform the convex cells back into source-local pixels. The half-plane
 * construction also handles two sites and collinear sites without jitter.
 */
function woodCells(source: FractureSourceRegion, count: number, angle: number, stretch: number, rootSeed: number): FracturePatternCell[] {
  const fromMetric = patternSpace(source.boundsPx, angle).scale(stretch, 1)
  const toMetric = fromMetric.invert()
  const bounds = projectedSourceBounds(source, toMetric)
  const sites = interiorWoodSites(source, count, rootSeed)
  const metricSites = sites.map(point => toMetric.applyToPoint(point))
  return sites.map((site, index) => {
    const cell = boundedVoronoiHalfPlaneCell(bounds, metricSites, index)
    if (cell.length < 3) throw new Error('Wood could not construct a cell for a seeded point.')
    return { site, shell: cell.map(point => fromMetric.applyToPoint(point)) }
  })
}

/** Uniform area sites with the region path's minimum source-pixel separation. */
function interiorWoodSites(source: FractureSourceRegion, count: number, seed: number): FracturePoint2D[] {
  const surface = new Mesh2DSurfaceSampler(source.geometry)
  const random = new SeededRandom(seed)
  const separation = Math.sqrt(source.areaPx2 / count) * 1e-4
  const sites: FracturePoint2D[] = []
  for (let site = 0; site < count; site++) {
    let point: FracturePoint2D | undefined
    for (let draw = 0; draw < MAX_WOOD_SITE_DRAWS; draw++) {
      const candidate = surface.sample(random.next(), random.next())
      if (sites.every(peer => Math.hypot(peer.x - candidate.x, peer.y - candidate.y) > separation)) {
        point = candidate
        break
      }
    }
    if (!point) throw new Error('Wood seed placement reached the sampling budget.')
    sites.push(point)
  }
  return sites
}

/**
 * A full fan of equal-angle convex sectors with one common center. The
 * outer chords are at least maxDistance from the center by the secant
 * relation R*cos(halfAngle). Every source corner fits even when the center
 * lies outside the source. Neighbors reuse the exact same spoke vertex.
 */
function glassCells(bounds: FractureBounds2D, center: FracturePoint2D,
  spokes: number, angle: number,
): FracturePatternCell[] {
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) {
    throw new RangeError('Glass requires a finite local center.')
  }
  const maxDistance = Math.hypot(
    Math.max(Math.abs(center.x - bounds.minX), Math.abs(center.x - bounds.maxX)),
    Math.max(Math.abs(center.y - bounds.minY), Math.abs(center.y - bounds.maxY)),
  )
  // Cover the whole bounding rectangle, including its farthest corner.
  const radius = (maxDistance + Math.max(1e-6, maxDistance * 1e-7)) / Math.cos(Math.PI / spokes)
  if (!Number.isFinite(radius)) throw new RangeError('Glass radial coverage exceeds the supported coordinate bounds.')
  const outer = Array.from({ length: spokes }, (_, i) => {
    const radians = ((angle % 360) + 360 * i / spokes) * Math.PI / 180
    return { x: center.x + radius * Math.cos(radians), y: center.y + radius * Math.sin(radians) }
  })
  return outer.map((point, i) => ({ shell: [center, point, outer[(i + 1) % outer.length]] }))
}

/** Convert pattern axes to source-local pixels by rotating around source bounds. */
function patternSpace(bounds: FractureBounds2D, angle: number): Matrix2D {
  return Matrix2D.translation(bounds.minX + (bounds.maxX - bounds.minX) / 2,
    bounds.minY + (bounds.maxY - bounds.minY) / 2).rotate(angle % 360)
}
