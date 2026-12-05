import { closedSegmentsMeet } from '@/lib/geometry/planar'
import { distToSegmentSq } from '@/lib/geometry/segmentDistance'
import type { FracturePoint2D } from '@/lib/types/fracture'
import { MAX_FRACTURE_CUT_PATH_POINTS } from './FractureCutGraph'

export const FRACTURE_MAX_MASK_DIMENSION = 1024
export const FRACTURE_MAX_MASK_PIXELS = FRACTURE_MAX_MASK_DIMENSION ** 2
export const FRACTURE_MAX_MASK_GAP_PX = 32
const MAX_THINNING_VISITS = 64_000_000
const MAX_SKELETON_PIXELS = 16_384
const MAX_GAP_ENDPOINTS = 1024
const EPSILON = 1e-9

interface MaskImage {
  readonly width: number
  readonly height: number
  readonly rgba: Uint8Array | Uint8ClampedArray
}

interface TraceSettings {
  readonly threshold: number
  readonly gapTolerancePx: number
}

interface Grid {
  readonly width: number
  readonly height: number
  readonly stride: number
  readonly offsets: readonly number[]
  readonly foreground: Uint8Array
}

interface Skeleton extends Grid {
  readonly live: Uint32Array
  readonly links: Uint8Array
}

interface Endpoint {
  readonly point: FracturePoint2D
  readonly dx: number
  readonly dy: number
}

type TracePath = readonly FracturePoint2D[]

const NEIGHBOR_COUNTS = Uint8Array.from({ length: 256 }, (_, mask) => {
  let count = 0
  for (; mask; mask &= mask - 1) count++
  return count
})

/**
 * Trace RGBA8 texels to zero-width cut lines in raster pixels, +Y down.
 * RGB uses normalized Rec.709 luma multiplied by normalized alpha. White
 * samples at or above threshold are foreground. Interior vertices are texel
 * centers (x+.5, y+.5), with symmetric even-width axis strokes recentered.
 * An endpoint supported by foreground all the way to the raster boundary
 * extends to that exact extent. Other open ends stay open. Closed loops
 * repeat their start. Isolated samples are omitted. Adjacent degree-three
 * junctions are welded to one exactly shared representative. Diagonal-only
 * neighbors connect without adding shortcuts across orthogonally linked corners.
 *
 * Gap tolerance measures distance between texel supports (center distance
 * minus one pixel). Only uniquely reciprocal, forward-facing, unobstructed
 * endpoints are bridged. A bridge is its own two-vertex path referencing the
 * original endpoints. This function borrows RGBA read-only, returns detached
 * polylines and rejects empty traces or excess work with a diagnostic.
 */
export function traceFractureMask(image: MaskImage, settings: TraceSettings): readonly TracePath[] {
  assertTraceInput(image, settings)
  const grid = thresholdGrid(image, settings.threshold)
  const skeleton = thinForeground(grid)
  const pixelRuns = tracePixelRuns(skeleton)
  const endpoints: Endpoint[] = []
  const junctions = junctionCoordinates(skeleton)
  const paths = pixelRuns.map(run => materializeRun(skeleton, run, junctions, endpoints))
    .filter(run => run.length >= 2)
  if (!paths.length) throw new Error('Mask Map has no traceable crack lines at this threshold.')
  paths.push(...bridgeGaps(skeleton, endpoints, settings.gapTolerancePx))
  if (paths.reduce((total, path) => total + path.length, 0) > MAX_FRACTURE_CUT_PATH_POINTS) {
    throw new RangeError('Mask Map crack trace exceeds the point budget. Simplify the mask.')
  }
  return paths
}

/** Guard allocation and ensure all scalar parameters are in raster units. */
function assertTraceInput({ width, height, rgba }: MaskImage, { threshold, gapTolerancePx }: TraceSettings): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > FRACTURE_MAX_MASK_DIMENSION || height > FRACTURE_MAX_MASK_DIMENSION
    || width * height > FRACTURE_MAX_MASK_PIXELS || rgba.length !== 4 * width * height) {
    throw new RangeError('Mask Map raster has invalid dimensions or exceeds the pixel budget.')
  }
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1
    || !Number.isFinite(gapTolerancePx) || gapTolerancePx < 0 || gapTolerancePx > FRACTURE_MAX_MASK_GAP_PX) {
    throw new RangeError('Mask Map threshold or gap tolerance is out of range.')
  }
}

/** Zero-pad one texel so neighbor reads and edge thinning have the same rules. */
function thresholdGrid({ width, height, rgba }: MaskImage, threshold: number): Grid {
  const stride = width + 2
  const foreground = new Uint8Array(stride * (height + 2))
  const thresholdUnits = threshold * (255 * 255 * 10_000)
  for (let y = 0, source = 0; y < height; y++) {
    for (let x = 0; x < width; x++, source += 4) {
      const luma = 2126 * rgba[source] + 7152 * rgba[source + 1] + 722 * rgba[source + 2]
      foreground[(y + 1) * stride + x + 1] = luma * rgba[source + 3] >= thresholdUnits ? 1 : 0
    }
  }
  return { width, height, stride, foreground, offsets: [-stride, 1 - stride, 1, stride + 1, stride, stride - 1, -1, -stride - 1] }
}

/**
 * Zhang–Suen parallel subiterations preserve thin strokes and 8-connectivity.
 * The lookup implements the two deletion conditions on their ordered
 * eight-neighbor mask. A stable compact live index avoids rescanning all
 * empty texels, and a work cap admits thick raster jobs before the graph pass.
 * https://dl.acm.org/doi/10.1145/357994.358023
 */
function thinForeground(grid: Grid): Skeleton {
  const pattern = grid.foreground.slice()
  const live = new Uint32Array(pattern.length)
  let count = 0
  for (let pixel = 0; pixel < pattern.length; pixel++) if (pattern[pixel]) live[count++] = pixel
  const marked = new Uint32Array(count)
  const rules = [makeThinningRule(false), makeThinningRule(true)]
  let visits = 0
  let edited: boolean
  do {
    edited = false
    for (const rule of rules) {
      visits += count
      if (visits > MAX_THINNING_VISITS) throw new RangeError('Mask Map thinning exceeds the raster work budget. Use narrower cracks.')
      let markCount = 0
      for (let i = 0; i < count; i++) {
        const pixel = live[i]
        if (rule[neighborMask(pattern, pixel, grid.offsets)]) marked[markCount++] = pixel
      }
      if (!markCount) continue
      edited = true
      for (let i = 0; i < markCount; i++) pattern[marked[i]] = 0
      let limit = 0
      for (let i = 0; i < count; i++) if (pattern[live[i]]) live[limit++] = live[i]
      count = limit
    }
  } while (edited)
  if (count > MAX_SKELETON_PIXELS) throw new RangeError('Mask Map has too many crack samples. Simplify the mask.')
  const links = new Uint8Array(pattern.length)
  for (let i = 0; i < count; i++) {
    const pixel = live[i]
    const mask = neighborMask(pattern, pixel, grid.offsets)
    let unique = mask
    for (let diagonal = 1; diagonal < 8; diagonal += 2) {
      const sides = (1 << (diagonal - 1)) | (1 << ((diagonal + 1) % 8))
      if (mask & sides) unique &= ~(1 << diagonal)
    }
    links[pixel] = unique
  }
  return { ...grid, live: live.subarray(0, count), links }
}

/** Encode the original two directional deletion masks and connectivity test. */
function makeThinningRule(secondPass: boolean): Uint8Array {
  return Uint8Array.from({ length: 256 }, (_, mask) => {
    const count = NEIGHBOR_COUNTS[mask]
    if (count < 2 || count > 6) return 0
    let transitions = 0
    for (let i = 0; i < 8; i++) {
      if (!(mask & (1 << i)) && (mask & (1 << ((i + 1) % 8)))) transitions++
    }
    if (transitions !== 1) return 0
    const corners = secondPass ? [0b01000101, 0b01010001] : [0b00010101, 0b01010100]
    return corners.some(corner => (mask & corner) === corner) ? 0 : 1
  })
}

/** Get the ordered N, NE, E, SE, S, SW, W and NW neighbor mask. */
function neighborMask(grid: Uint8Array, pixel: number, offsets: readonly number[]): number {
  let mask = 0
  for (let i = 0; i < 8; i++) mask |= grid[pixel + offsets[i]] << i
  return mask
}

/** Consume each undirected graph edge once. Open runs start at an endpoint
 * or junction. Remaining degree-two edges form closed runs. */
function tracePixelRuns(skeleton: Skeleton): number[][] {
  const { live, links, offsets } = skeleton
  const remaining = links.slice()
  const result: number[][] = []
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < live.length; i++) {
      const first = live[i]
      if (pass === 0 && NEIGHBOR_COUNTS[links[first]] === 2) continue
      while (remaining[first]) {
        const run = [first]
        let current = first
        do {
          const edgeBit = remaining[current] & -remaining[current]
          const direction = 31 - Math.clz32(edgeBit)
          const next = current + offsets[direction]
          remaining[current] ^= edgeBit
          remaining[next] &= ~(1 << ((direction + 4) % 8))
          run.push(next)
          current = next
        } while (current !== first && remaining[current] && NEIGHBOR_COUNTS[links[current]] === 2)
        result.push(run)
      }
    }
  }
  return result
}

/** Map every touching junction pixel to one centroid object. Internal cluster
 * edges become zero-length and disappear during collinear normalization. */
function junctionCoordinates({ live, links, offsets, stride }: Skeleton): Map<number, FracturePoint2D> {
  const seen = new Uint8Array(links.length)
  const coordinates = new Map<number, FracturePoint2D>()
  for (let i = 0; i < live.length; i++) {
    const pixel = live[i]
    if (seen[pixel] || NEIGHBOR_COUNTS[links[pixel]] < 3) continue
    const cluster = [pixel]
    seen[pixel] = 1
    let x = 0, y = 0
    for (let j = 0; j < cluster.length; j++) {
      const item = cluster[j]
      x += item % stride - .5
      y += Math.floor(item / stride) - .5
      for (let direction = 0; direction < offsets.length; direction++) {
        const next = item + offsets[direction]
        if ((links[item] & (1 << direction)) && !seen[next] && NEIGHBOR_COUNTS[links[next]] >= 3) {
          seen[next] = 1
          cluster.push(next)
        }
      }
    }
    const point = { x: x / cluster.length, y: y / cluster.length }
    cluster.forEach(item => coordinates.set(item, point))
  }
  return coordinates
}

/** Apply symmetric pixel-center placement, cap continuation and collinear reduction. */
function materializeRun(
  grid: Skeleton, run: readonly number[], junctions: ReadonlyMap<number, FracturePoint2D>, endpoints: Endpoint[],
): TracePath {
  const points = run.map((pixel, index) => {
    const previous = run[Math.max(index - 1, 0)], next = run[Math.min(index + 1, run.length - 1)]
    return junctions.get(pixel) ?? centeredPoint(grid, pixel, previous, next)
  })
  const last = run.length - 1
  let startExtension: FracturePoint2D | undefined, endExtension: FracturePoint2D | undefined
  if (run[0] === run[last]) points[last] = points[0]
  for (const end of [0, last]) {
    if (NEIGHBOR_COUNTS[grid.links[run[end]]] !== 1) continue
    const nearby = end === 0 ? Math.min(4, last) : Math.max(last - 4, 0)
    const point = points[end]
    const length = Math.hypot(point.x - points[nearby].x, point.y - points[nearby].y)
    if (length <= EPSILON) continue
    const dx = (point.x - points[nearby].x) / length, dy = (point.y - points[nearby].y) / length
    const extended = extendToStrokeCap(grid, point, dx, dy)
    if (end === 0) startExtension = extended
    else endExtension = extended
    if (extended.x > 0 && extended.x < grid.width && extended.y > 0 && extended.y < grid.height) {
      endpoints.push({ point: extended, dx, dy })
    }
  }
  if (startExtension) points.unshift(startExtension)
  if (endExtension) points.push(endExtension)
  return simplifyCollinear(points)
}

/** Symmetric support across a straight axis, correcting at most half a texel.
 * Larger changes near elbows or intersections would displace a branch. */
function centeredPoint(grid: Grid, pixel: number, previous: number, next: number): FracturePoint2D {
  const { stride, foreground } = grid
  const x = pixel % stride - .5, y = Math.floor(pixel / stride) - .5
  const vertical = Boolean(next !== previous && (next - previous) % stride === 0)
  const horizontal = !vertical && Math.floor(previous / stride) === Math.floor(next / stride)
  if (!vertical && !horizontal) return { x, y }
  const perpendicular = vertical ? 1 : stride
  let left = 0, right = 0
  while (foreground[pixel - (left + 1) * perpendicular] && left <= 32) left++
  while (foreground[pixel + (right + 1) * perpendicular] && right <= 32) right++
  const correction = left <= 32 && right <= 32 && Math.abs(right - left) <= 1 ? (right - left) / 2 : 0
  return vertical ? { x: x + correction, y } : { x, y: y + correction }
}

/** Walk raster cell crossings along the outward ray while original stroke
 * pixels remain connected. At a black pixel, project the last white texel
 * center back to the ray. An exit through a raster edge is exact. */
function extendToStrokeCap(grid: Grid, start: FracturePoint2D, dx: number, dy: number): FracturePoint2D {
  const { width, height, stride, foreground } = grid
  let x = Math.floor(start.x), y = Math.floor(start.y), entered = 0
  const stepX = Math.sign(dx), stepY = Math.sign(dy)
  for (;;) {
    const tx = !stepX ? Infinity : ((stepX > 0 ? x + 1 : x) - start.x) / dx
    const ty = !stepY ? Infinity : ((stepY > 0 ? y + 1 : y) - start.y) / dy
    const exit = Math.min(tx, ty)
    const nextX = x + (Math.abs(tx - exit) <= EPSILON ? stepX : 0)
    const nextY = y + (Math.abs(ty - exit) <= EPSILON ? stepY : 0)
    if (nextX < 0 || nextX >= width || nextY < 0 || nextY >= height) {
      return {
        x: nextX < 0 ? 0 : nextX >= width ? width : start.x + exit * dx,
        y: nextY < 0 ? 0 : nextY >= height ? height : start.y + exit * dy,
      }
    }
    if (!foreground[(nextY + 1) * stride + nextX + 1]) {
      const center = (x + .5 - start.x) * dx + (y + .5 - start.y) * dy
      const stop = Math.max(entered, Math.min(exit, center))
      return { x: start.x + stop * dx, y: start.y + stop * dy }
    }
    x = nextX
    y = nextY
    entered = exit
  }
}

/** Remove zero-length cluster edges and redundant forward collinear vertices. */
function simplifyCollinear(points: readonly FracturePoint2D[]): TracePath {
  const result: FracturePoint2D[] = []
  for (const point of points) {
    const last = result[result.length - 1]
    if (last && point.x === last.x && point.y === last.y) continue
    const before = result[result.length - 2]
    if (before && last) {
      const ax = last.x - before.x, ay = last.y - before.y
      const bx = point.x - last.x, by = point.y - last.y
      if (Math.abs(ax * by - ay * bx) <= EPSILON && ax * bx + ay * by > 0) result.pop()
    }
    result.push(point)
  }
  return result
}

/** Add only mutually closest direction-compatible bridges without ties,
 * crossing or ending at an unrelated skeleton branch. */
function bridgeGaps(grid: Skeleton, endpoints: readonly Endpoint[], tolerance: number): TracePath[] {
  if (!tolerance || endpoints.length < 2) return []
  if (endpoints.length > MAX_GAP_ENDPOINTS) throw new RangeError('Mask Map has too many open ends for gap bridging.')
  const best = new Int32Array(endpoints.length).fill(-1)
  const lengths = new Float64Array(endpoints.length).fill(Infinity)
  const tied = new Uint8Array(endpoints.length)
  const note = (a: number, b: number, distance: number) => {
    if (distance < lengths[a] - EPSILON) { best[a] = b; lengths[a] = distance; tied[a] = 0 }
    else if (Math.abs(distance - lengths[a]) <= EPSILON) tied[a] = 1
  }
  for (let i = 0; i < endpoints.length; i++) {
    const a = endpoints[i]
    for (let j = i + 1; j < endpoints.length; j++) {
      const b = endpoints[j]
      const x = b.point.x - a.point.x, y = b.point.y - a.point.y, length = Math.hypot(x, y)
      if (length <= 1 + EPSILON || length > tolerance + 1 + EPSILON
        || (x * a.dx + y * a.dy) / length < Math.SQRT1_2
        || (x * b.dx + y * b.dy) / length > -Math.SQRT1_2
        || bridgeHitsSkeleton(grid, a.point, b.point)) continue
      note(i, j, length)
      note(j, i, length)
    }
  }
  const accepted: TracePath[] = []
  for (let i = 0; i < endpoints.length; i++) {
    const j = best[i]
    if (j <= i || best[j] !== i || tied[i] || tied[j]) continue
    const a = endpoints[i].point, b = endpoints[j].point
    if (!accepted.some(path => closedSegmentsMeet(a, b, path[0], path[1]))) accepted.push([a, b])
  }
  return accepted
}

/** Test rounded raster adjacency around a bounded gap. An existing center
 * less than 0.75 px from the bridge interior blocks even a diagonal crossing. */
function bridgeHitsSkeleton({ links, stride, width, height }: Skeleton, a: FracturePoint2D, b: FracturePoint2D): boolean {
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - .75))
  const maxX = Math.min(width - 1, Math.floor(Math.max(a.x, b.x) + .75))
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - .75))
  const maxY = Math.min(height - 1, Math.floor(Math.max(a.y, b.y) + .75))
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!links[(y + 1) * stride + x + 1]) continue
      const { dSq, t } = distToSegmentSq(x + .5, y + .5, a.x, a.y, b.x, b.y)
      if (t > EPSILON && t < 1 - EPSILON && dSq < .75 ** 2
        && Math.hypot(x + .5 - a.x, y + .5 - a.y) > .75
        && Math.hypot(x + .5 - b.x, y + .5 - b.y) > .75) return true
    }
  }
  return false
}
