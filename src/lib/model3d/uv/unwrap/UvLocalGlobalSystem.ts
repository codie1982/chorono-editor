import type { UvPoint, UvWinding } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { ConstrainedUvSystem } from './ConstrainedUvSystem'
import type { UvChart } from './uvDiskCharts'
import { uvTriangleGradient } from './uvTriangleGradient'
import { uvConformalRows } from './uvConformalRows'
import type { UvLinearRow } from './sparseLeastSquares'
import type { UvWeightedTarget } from './uvPinTargets'

export type UvRelaxGoal = 'shape' | 'angles'
export type UvLocalGoal = UvRelaxGoal | 'conformal'

type UvGradientTriangle = UvChart['triangles'][number] & ReturnType<typeof uvTriangleGradient>

interface UvLocalGlobalOptions {
  readonly fixed: ReadonlyMap<number, UvPoint>
  readonly soft: readonly UvWeightedTarget[]
  readonly metric: UvPoint
  readonly origin: UvPoint
  readonly orientation: UvWinding
  readonly goal: UvLocalGoal
  readonly referenceScale: number
}

/** Precompute area-weighted, mesh-local triangle gradients in source winding.
 * The optional map supplies a physically calibrated coordinate space. */
export function uvChartGradients(chart: UvChart, mapPosition: (point: UvPosition) => UvPosition = point => point): UvGradientTriangle[] {
  return chart.triangles.map(triangle => {
    const [a, b, c] = triangle.indices.map(id => mapPosition(chart.vertices[id][0].position))
    return { ...triangle, ...uvTriangleGradient(a, b, c, triangle.faceId) }
  })
}

/** Shared numerical fit for ARAP unwrap, shape/angle Relax and local Unfold.
 * Owns fixed sparse rows and the eliminated linear system. Each call borrows
 * the current coordinates and returns a detached estimate in authored UV units.
 * A caller validates candidates before using them. The shape goal fits proper
 * rotations to one chart scale, and the angles goal fits local similarities.
 * https://cs.harvard.edu/~sjg/papers/arap.pdf */
export class UvLocalGlobalSystem {
  private readonly rows: readonly UvLinearRow[]
  private readonly system: ConstrainedUvSystem

  constructor(private readonly triangles: readonly UvGradientTriangle[], vertexCount: number,
    private readonly options: UvLocalGlobalOptions) {
    const { fixed, soft, goal, orientation } = options
    this.rows = triangles.flatMap(triangle => goal === 'conformal' ? uvConformalRows(triangle, orientation) : gradientRows(triangle))
    this.system = new ConstrainedUvSystem(vertexCount, this.rows, new Set(fixed.keys()), soft)
  }

  /** Fit each frame and solve its constrained global least-squares step. */
  propose(points: readonly UvPoint[]): readonly UvPoint[] {
    const { fixed, soft, metric, origin } = this.options
    return this.system.solve({ fixed, soft, metric, origin, initial: points, rhs: this.triangleTargets(points) }).points
  }

  /** Report area-weighted fitting energy including weighted pin deviations. */
  energy(points: readonly UvPoint[]): number {
    const targets = this.triangleTargets(points)
    const { origin, metric: [mu, mv], soft } = this.options
    let energy = 0
    this.rows.forEach(({ indices, weights }, row) => {
      const value = indices.reduce((sum, index, i) => {
        const axis = index % 2
        return sum + weights[i] * (points[index >> 1][axis] - origin[axis]) * (axis ? mv : mu)
      }, 0)
      energy += (value - (targets?.[row] ?? 0)) ** 2
    })
    for (const { vertex, point, weight } of soft) {
      const [u, v] = points[vertex]
      energy += weight * (((u - point[0]) * mu) ** 2 + ((v - point[1]) * mv) ** 2)
    }
    return energy
  }

  /** Polar fit of the 2×2 area-weighted Jacobian. The sum and difference
   * give the closest proper rotation without an SVD. For a deliberately
   * mirrored island, flip U in the fit and then invert that reflection. */
  private triangleTargets(points: readonly UvPoint[]): Float64Array | undefined {
    const { goal, origin, metric: [mu, mv], orientation: sign, referenceScale } = this.options
    if (goal === 'conformal') return undefined
    const targets = new Float64Array(this.rows.length)
    this.triangles.forEach(({ indices, dx, dy, doubleArea }, index) => {
      let ux = 0, uy = 0, vx = 0, vy = 0
      for (let corner = 0; corner < 3; corner++) {
        const point = points[indices[corner]]
        const u = (point[0] - origin[0]) * mu * sign, v = (point[1] - origin[1]) * mv
        ux += dx[corner] * u
        uy += dy[corner] * u
        vx += dx[corner] * v
        vy += dy[corner] * v
      }
      const x = ux + vy, y = vx - uy, length = Math.hypot(x, y)
      const magnitude = goal === 'angles' ? length / 2 : referenceScale * Math.sqrt(doubleArea)
      const [cos, sin] = length > 0 ? [x / length, y / length] : [1, 0]
      targets.set([sign * magnitude * cos, -sign * magnitude * sin, magnitude * sin, magnitude * cos], 4 * index)
    })
    return targets
  }
}

/** Independent U and V gradient rows for the local/global energies. */
function gradientRows({ indices, dx, dy }: UvGradientTriangle): UvLinearRow[] {
  const u = indices.map(id => 2 * id), v = indices.map(id => 2 * id + 1)
  return [{ indices: u, weights: dx }, { indices: u, weights: dy },
    { indices: v, weights: dx }, { indices: v, weights: dy }]
}
