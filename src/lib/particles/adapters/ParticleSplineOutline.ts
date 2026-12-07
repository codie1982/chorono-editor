import { bezierLengthTable, parameterAtArcLength, type BezierLengthTable } from '@/lib/geometry/bezier/arcLength'
import { evaluateBezier } from '@/lib/geometry/bezier/curves'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Layer } from '@/lib/types'
import type { SplinePathData, SplineSegment } from '@/lib/types/spline'
import { splineToPathDefinition } from '@/lib/spline/splineToPath'
import type { ResourceAllocator, ResourceReservation } from '@/lib/resources/budget/types'

interface Curve {
  readonly segment: SplineSegment
  readonly controls: readonly Vec2[]
}
interface Arc {
  readonly curve: Curve
  readonly table: BezierLengthTable
  readonly start: number
  readonly end: number
}
interface ArcIndex {
  readonly basis: Matrix2D
  readonly arcs: readonly Arc[]
  readonly total: number
}
interface SplinePose {
  readonly source: SplinePathData
  readonly curves: ReadonlyMap<string, Curve>
  readonly memory: ResourceReservation
  readonly geometryBytes: number
  index?: ArcIndex
}
const MAX_SEGMENTS = 2048, MAX_ARC_SAMPLES = 65536, ARC_TOLERANCE_PX = 0.25

/** Own the latest exact native outline pose and optional world arc lookup per
 * bound layer. Births share each arc table. Followers retain only a directed
 * segment identity and t, outside scene JSON and independently of tessellation.
 * Replacing a pose or disposing the environment releases its reservation. */
export class ParticleSplineOutline {
  private readonly poses = new Map<string, SplinePose>()

  constructor(private readonly budget: ResourceAllocator) {}

  /** Capture an arc-weighted segment at u ∈ [0,1] in the birth world affine.
   * Evaluate the same t on each subsequent local Bézier, even if the curve
   * changes curvature, crosses another edge or temporarily collapses. */
  bind(layer: Layer, matrix: Matrix2D, u: number): (layer: Layer) => Vec2 {
    const index = this.arcIndex(this.pose(layer), matrix), distance = u * index.total
    let lo = 0, hi = index.arcs.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (distance < index.arcs[mid].end) hi = mid
      else lo = mid + 1
    }
    const { curve, table, start } = index.arcs[lo]
    const { id, type, fromPointId, toPointId } = curve.segment
    const t = parameterAtArcLength(table, distance - start)
    return next => {
      const current = this.pose(next).curves.get(id), segment = current?.segment
      if (!current || !segment || segment.type !== type || segment.fromPointId !== fromPointId || segment.toPointId !== toPointId)
        throw new Error('Particle emission spline segment topology changed')
      return evaluateBezier(current.controls, t)
    }
  }

  /** Release all derived curve and arc-index reservations. */
  dispose(): void {
    this.poses.forEach(pose => pose.memory.release())
    this.poses.clear()
  }

  /** Read the canonical curve controls for one evaluated source pose. */
  private pose(layer: Layer): SplinePose {
    const source = layer.type === 'spline' ? layer.spline : undefined
    if (!source) throw new Error('Particle emission spline source topology changed')
    const previous = this.poses.get(layer.id)
    if (previous?.source === source) return previous
    const count = Object.keys(source.segments).length
    if (count > MAX_SEGMENTS) throw new Error('Particle spline segment budget exceeded')
    const geometryBytes = 256 + count * 320
    const memory = this.budget.reserve('derived', geometryBytes)
    if (!memory) throw new Error('Particle spline geometry memory admission refused')
    try {
      const curves = new Map<string, Curve>()
      splineToPathDefinition(source, { onSegment(segment, start, end) {
        const controls = [{ x: start.x, y: start.y }]
        if (end.type === 'C' || end.type === 'Q') controls.push({ x: end.x1, y: end.y1 })
        if (end.type === 'C') controls.push({ x: end.x2, y: end.y2 })
        controls.push({ x: end.x, y: end.y })
        if (controls.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) throw new Error('Particle spline controls must be finite')
        curves.set(segment.id, { segment, controls })
      } })
      const pose = { source, curves, memory, geometryBytes }
      memory.commit()
      this.poses.set(layer.id, pose)
      previous?.memory.release()
      return pose
    } catch (error) { memory.release(); throw error }
  }

  /** Build bounded world-pixel length tables only at birth. Translation has
   * no effect on arc length. Share 0.25 px error across all source curves. */
  private arcIndex(pose: SplinePose, matrix: Matrix2D): ArcIndex {
    const cached = pose.index, basis = cached?.basis
    if (basis && basis.a === matrix.a && basis.b === matrix.b && basis.c === matrix.c && basis.d === matrix.d) return cached
    const scratch = this.budget.reserve('scratch', 8 * 1024 ** 2)
    if (!scratch) throw new Error('Particle spline arc scratch admission refused')
    try {
      const arcs: Arc[] = [], tolerance = ARC_TOLERANCE_PX / Math.max(1, pose.curves.size)
      let samples = 0, total = 0
      pose.curves.forEach(curve => {
        const remaining = MAX_ARC_SAMPLES - samples
        if (remaining < 2) throw new Error('Particle spline arc sample budget exceeded')
        const origin = curve.controls[0]
        const controls = curve.controls.map(p => matrix.applyToVector({ x: p.x - origin.x, y: p.y - origin.y }))
        const table = bezierLengthTable(controls, tolerance, Math.min(32768, 2 * remaining - 3))
        if (table.length === 0) return
        const start = total
        total += table.length
        samples += table.samples.length
        arcs.push({ curve, table, start, end: total })
      })
      if (!arcs.length) throw new Error('Particle source has zero spline outline length')
      if (!pose.memory.resize(pose.geometryBytes + samples * 48 + arcs.length * 128)) throw new Error('Particle spline arc memory admission refused')
      return pose.index = { basis: matrix, arcs, total }
    } finally { scratch.release() }
  }
}
