import type { UvPin, UvPoint, UvWinding } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import type { UvCorner } from '../uvTopology'
import type { UvEditRegion } from './uvDiskCharts'
import { sameUvPoint, uvPinTargets } from './uvPinTargets'
import { signedUvDoubleArea, type UvLayoutTriangle } from '../validateUvLayout'
import { UvLocalGlobalSystem, uvChartGradients, type UvRelaxGoal as RigidRelaxGoal } from './UvLocalGlobalSystem'
import { SlimUvSystem } from './SlimUvSystem'

export type UvRelaxGoal = RigidRelaxGoal | 'slim'
export type UvLocalGoal = UvRelaxGoal | 'conformal'

/** A connected local/global solve over one existing UV region. The source
 * UV area sets the reference ARAP scale unless a density target is supplied.
 * The angles objective instead allows the optimal uniform scale per triangle.
 * Minimum stretch reweights the rotation fit with symmetric Dirichlet energy.
 * Local Unfold uses the linear conformal energy with existing UV constraints.
 * An orientation-specific solve preserves a fully mirrored island. Candidate
 * steps are detached and must pass the caller's full-layout validation.
 * https://diglib.eg.org/items/1c7f0781-b0b2-4934-9ebb-cb558c399221 */
export class RelaxUvRegion {
  private readonly triangles: ReturnType<typeof uvChartGradients>
  private readonly orientation: UvWinding
  readonly fit: UvLocalGlobalSystem | SlimUvSystem
  readonly startingPoints: readonly UvPoint[]
  readonly mobility: readonly number[]
  readonly surfaceDoubleArea: number

  constructor(readonly region: UvEditRegion, pins: Readonly<Record<string, UvPin>>, metric: UvPoint,
    preserveBoundary: boolean, goal: UvLocalGoal, targetScale?: number,
    mapPosition?: (point: UvPosition) => UvPosition, weights?: ReadonlyMap<string, number>) {
    const points = region.vertices.map(refs => refs[0].uv)
    this.startingPoints = points
    const { fixed, soft } = uvPinTargets(region, pins)
    const boundary = new Set(region.selectionBorder)
    if (preserveBoundary) for (const id of Array.from(region.boundary)) boundary.add(id)
    const mobility = weights ? region.vertices.map(refs => refs.reduce((min, corner) => Math.min(min, weights.get(corner.id) ?? 0), 1)) : undefined
    mobility?.forEach((weight, id) => { if (weight === 0) boundary.add(id) })
    for (const [id, point] of Array.from(fixed)) {
      if (!sameUvPoint(points[id], point))
        throw new Error('Apply the hard pin targets before using Relax.')
    }
    for (const id of Array.from(boundary)) fixed.set(id, points[id])
    // A free island needs a translation anchor even if it has one boundary loop.
    if (!fixed.size && (goal === 'conformal' || !soft.length)) fixed.set(0, points[0])
    if (goal === 'conformal') anchorConformalScale(fixed, points, metric)
    this.mobility = points.map((_, id) => fixed.has(id) ? 0 : mobility?.[id] ?? 1)
    this.triangles = uvChartGradients(region, mapPosition)
    const first = this.triangles[0].indices
    const expected = region.triangles.find(triangle => triangle.winding !== undefined)?.winding
    this.orientation = expected ?? (signedUvDoubleArea([points[first[0]], points[first[1]], points[first[2]]]) < 0 ? -1 : 1)
    if (region.triangles.some(triangle => triangle.winding !== undefined && triangle.winding !== this.orientation))
      throw new Error('Relax needs consistent expected winding within each UV region.')
    this.surfaceDoubleArea = this.triangles.reduce((sum, triangle) => sum + triangle.doubleArea, 0)
    const referenceScale = targetScale ?? Math.sqrt(this.uvDoubleArea(points) * metric[0] * metric[1] / this.surfaceDoubleArea)
    if (!(referenceScale > 0) || !Number.isFinite(referenceScale)) throw new Error('Relax needs nonzero UV area.')
    const fit = { fixed, soft, metric, origin: points[0], orientation: this.orientation, referenceScale }
    this.fit = goal === 'slim' ? new SlimUvSystem(this.triangles, fit)
      : new UvLocalGlobalSystem(this.triangles, points.length, { ...fit, goal })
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
}

/** Keep the existing UV scale when the brush covers every other anchor. */
function anchorConformalScale(fixed: Map<number, UvPoint>, points: readonly UvPoint[], [mu, mv]: UvPoint): void {
  const origin = fixed.values().next().value!
  if (Array.from(fixed.values()).some(point => !sameUvPoint(point, origin))) return
  let opposite = -1, distance = 0
  points.forEach(([u, v], id) => {
    const next = ((u - origin[0]) * mu) ** 2 + ((v - origin[1]) * mv) ** 2
    if (next > distance) { distance = next; opposite = id }
  })
  if (opposite < 0) throw new Error('Local Unfold needs distinct UV anchors.')
  fixed.set(opposite, points[opposite])
}
