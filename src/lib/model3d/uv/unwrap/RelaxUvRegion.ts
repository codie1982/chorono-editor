import type { UvPin, UvPoint, UvWinding } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import type { UvCorner } from '../uvTopology'
import { ConstrainedUvSystem } from './ConstrainedUvSystem'
import type { UvEditRegion } from './uvDiskCharts'
import type { UvLinearRow } from './sparseLeastSquares'
import { sameUvPoint, uvPinTargets, type UvWeightedTarget } from './uvPinTargets'
import { uvTriangleGradient } from './uvTriangleGradient'
import { signedUvDoubleArea, type UvLayoutTriangle } from '../validateUvLayout'

export type UvRelaxGoal = 'shape' | 'angles'

interface RelaxTriangle {
  readonly faceId: string
  readonly indices: readonly [number, number, number]
  readonly corners: readonly [UvCorner, UvCorner, UvCorner]
  readonly dx: readonly number[]
  readonly dy: readonly number[]
  readonly doubleArea: number
}

/** A connected local/global solve over one existing UV region. The source
 * UV area sets the reference ARAP scale unless a density target is supplied.
 * The angles objective instead allows the optimal uniform scale per triangle.
 * An orientation-specific solve preserves a fully mirrored island. Candidate
 * steps are detached and must pass the caller's full-layout validation.
 * https://diglib.eg.org/items/1c7f0781-b0b2-4934-9ebb-cb558c399221 */
export class RelaxUvRegion {
  private readonly triangles: readonly RelaxTriangle[]
  private readonly rows: readonly UvLinearRow[]
  private readonly fixed: ReadonlyMap<number, UvPoint>
  private readonly soft: readonly UvWeightedTarget[]
  private readonly system: ConstrainedUvSystem
  private readonly origin: UvPoint
  private readonly orientation: UvWinding
  readonly startingPoints: readonly UvPoint[]
  readonly surfaceDoubleArea: number
  private readonly referenceScale: number

  constructor(readonly region: UvEditRegion, pins: Readonly<Record<string, UvPin>>, private readonly metric: UvPoint,
    preserveBoundary: boolean, private readonly goal: UvRelaxGoal, targetScale?: number,
    mapPosition: (point: UvPosition) => UvPosition = point => point) {
    const points = region.vertices.map(refs => refs[0].uv)
    this.startingPoints = points
    this.origin = points[0]
    const { fixed, soft } = uvPinTargets(region, pins)
    const boundary = new Set(region.selectionBorder)
    if (preserveBoundary) for (const id of Array.from(region.boundary)) boundary.add(id)
    for (const [id, point] of Array.from(fixed)) {
      if (!sameUvPoint(points[id], point))
        throw new Error('Apply the hard pin targets before using Relax.')
    }
    for (const id of Array.from(boundary)) fixed.set(id, points[id])
    // A free island needs a translation anchor even if it has one boundary loop.
    if (!fixed.size && !soft.length) fixed.set(0, points[0])
    this.fixed = fixed
    this.soft = soft
    this.triangles = region.triangles.map(({ indices, corners, faceId }) => {
      const [a, b, c] = indices.map(id => mapPosition(region.vertices[id][0].position))
      return { indices, corners, faceId, ...uvTriangleGradient(a, b, c, faceId) }
    })
    const first = this.triangles[0].indices
    const expected = region.triangles.find(triangle => triangle.winding !== undefined)?.winding
    this.orientation = expected ?? (signedUvDoubleArea([points[first[0]], points[first[1]], points[first[2]]]) < 0 ? -1 : 1)
    if (region.triangles.some(triangle => triangle.winding !== undefined && triangle.winding !== this.orientation))
      throw new Error('Relax needs consistent expected winding within each UV region.')
    this.surfaceDoubleArea = this.triangles.reduce((sum, triangle) => sum + triangle.doubleArea, 0)
    this.referenceScale = targetScale ?? Math.sqrt(this.uvDoubleArea(points) * metric[0] * metric[1] / this.surfaceDoubleArea)
    if (!(this.referenceScale > 0) || !Number.isFinite(this.referenceScale)) throw new Error('Relax needs nonzero UV area.')
    this.rows = this.triangles.flatMap(({ indices, dx, dy }) => {
      const u = indices.map(id => 2 * id), v = indices.map(id => 2 * id + 1)
      return [{ indices: u, weights: dx }, { indices: u, weights: dy },
        { indices: v, weights: dx }, { indices: v, weights: dy }]
    })
    this.system = new ConstrainedUvSystem(points.length, this.rows, new Set(fixed.keys()), soft)
  }

  /** Build the oriented UV draw triangles for validation in the whole layout. */
  layout(points: readonly UvPoint[]): UvLayoutTriangle[] {
    return this.triangles.map(({ indices: [a, b, c], corners: [first, second, third], faceId }) =>
      ({ faceId, uv: [this.cornerUv(first, a, points), this.cornerUv(second, b, points), this.cornerUv(third, c, points)],
        orientation: this.orientation }))
  }

  /** Absolute double area of the region in UV units, before pixel conversion. */
  uvDoubleArea(points: readonly UvPoint[]): number {
    return this.layout(points).reduce((sum, { uv }) => sum + Math.abs(signedUvDoubleArea(uv)), 0)
  }

  /** Move each corner by its linked UV point's offset. Preserve the exact
   * values of stationary corners, including near-equal seam-free copies. */
  cornerUv(corner: UvCorner, vertex: number, points: readonly UvPoint[]): UvPoint {
    const from = this.startingPoints[vertex], point = points[vertex]
    if (sameUvPoint(corner.uv, from)) return point
    if (sameUvPoint(point, from)) return corner.uv
    return [corner.uv[0] + (point[0] - from[0]), corner.uv[1] + (point[1] - from[1])]
  }

  /** Compute a global least-squares move for the current per-triangle frames. */
  propose(points: readonly UvPoint[]): readonly UvPoint[] {
    return this.system.solve({ fixed: this.fixed, soft: this.soft, metric: this.metric, origin: this.origin,
      initial: points, rhs: this.triangleTargets(points) }).points
  }

  /** Area-weighted fitting energy including all soft constraints. */
  energy(points: readonly UvPoint[]): number {
    const targets = this.triangleTargets(points)
    const [mu, mv] = this.metric
    let energy = 0
    this.rows.forEach(({ indices, weights }, row) => {
      const axis = indices[0] % 2, metric = axis ? mv : mu
      const value = indices.reduce((sum, index, i) => sum + weights[i] * (points[index >> 1][axis] - this.origin[axis]) * metric, 0)
      energy += (value - targets[row]) ** 2
    })
    for (const { vertex, point, weight } of this.soft) {
      const [u, v] = points[vertex]
      energy += weight * (((u - point[0]) * mu) ** 2 + ((v - point[1]) * mv) ** 2)
    }
    return energy
  }

  /** Polar fit of the 2×2 area-weighted Jacobian. The sum and difference
   * give the closest proper rotation without an SVD. For a deliberately
   * mirrored island, flip U in the fit and then invert that reflection. */
  private triangleTargets(points: readonly UvPoint[]): Float64Array {
    const targets = new Float64Array(this.rows.length)
    const [mu, mv] = this.metric, sign = this.orientation
    this.triangles.forEach(({ indices, dx, dy, doubleArea }, index) => {
      let ux = 0, uy = 0, vx = 0, vy = 0
      for (let corner = 0; corner < 3; corner++) {
        const point = points[indices[corner]]
        const u = (point[0] - this.origin[0]) * mu * sign, v = (point[1] - this.origin[1]) * mv
        ux += dx[corner] * u
        uy += dy[corner] * u
        vx += dx[corner] * v
        vy += dy[corner] * v
      }
      const x = ux + vy, y = vx - uy, length = Math.hypot(x, y)
      const magnitude = this.goal === 'angles' ? length / 2 : this.referenceScale * Math.sqrt(doubleArea)
      const [cos, sin] = length > 0 ? [x / length, y / length] : [1, 0]
      targets.set([sign * magnitude * cos, -sign * magnitude * sin, magnitude * sin, magnitude * cos], 4 * index)
    })
    return targets
  }
}
