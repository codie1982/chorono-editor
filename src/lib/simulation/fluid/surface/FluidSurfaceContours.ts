import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { FluidSurfaceField } from './FluidSurfaceField'
import { MAX_FLUID_SURFACE_VERTICES } from './FluidSurfaceLimits'

// Corner bits run clockwise from upper left. Edge numbers start at the top.
const CASES: readonly (readonly [number, number] | undefined)[] = [
  undefined, [3, 0], [0, 1], [3, 1], [1, 2], undefined, [0, 2], [3, 2],
  [2, 3], [2, 0], undefined, [2, 1], [1, 3], [1, 0], [0, 3], undefined,
]

/** Extract closed contours of a zero-bordered sampled field. Deterministic
 * row-major marching squares assigns one ID to each crossed grid edge.
 * Intersections stay strictly inside their edges and shared endpoints have
 * exactly two incident segments. No geometric epsilon weld is needed. */
export function traceFluidSurface(grid: FluidSurfaceField, threshold: number): Vec2[][] {
  const graph = new ContourGraph(grid, threshold)
  const { rows, columns, values } = grid
  const tieTolerance = Math.max(Number.MIN_VALUE, threshold * 8 * Number.EPSILON)
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const index = row * columns + column
      const a = values[index] - threshold, b = values[index + 1] - threshold
      const c = values[index + columns + 1] - threshold, d = values[index + columns] - threshold
      const mask = (a > tieTolerance ? 1 : 0) | (b > tieTolerance ? 2 : 0)
        | (c > tieTolerance ? 4 : 0) | (d > tieTolerance ? 8 : 0)
      const ordinary = CASES[mask]
      if (ordinary) graph.join(index, ordinary[0], ordinary[1])
      else if (mask === 5 || mask === 10) {
        if (diagonalACConnects(mask, a, b, c, d, tieTolerance)) {
          graph.join(index, 0, 1)
          graph.join(index, 2, 3)
        } else {
          graph.join(index, 0, 3)
          graph.join(index, 1, 2)
        }
      }
    }
  }
  return graph.rings()
}

/** Bilinear asymptotic decider. A and C share the sign favored by
 * a*c−b*d. The true saddle tie keeps diagonally opposite filled corners
 * separate, excluding a zero-width connection. Normalize first to keep
 * the product within the numeric range.
 * https://escholarship.org/uc/item/17p025zk
 */
function diagonalACConnects(mask: number, a: number, b: number, c: number, d: number, tolerance: number): boolean {
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d))
  const normalized = (value: number) => Math.abs(value) <= tolerance ? 0 : value / scale
  const ac = normalized(a) * normalized(c)
  const bd = normalized(b) * normalized(d)
  const difference = ac - bd
  return Math.abs(difference) <= 8 * Number.EPSILON * Math.max(ac, bd) ? mask === 10 : difference > 0
}

/** A sparse, bounded degree-two graph over exact grid edges. Node/adjacency
 * arrays are temporary and owned by one call; published point objects use
 * the same local-pixel Float32 coordinates as the derived triangle mesh. */
class ContourGraph {
  private readonly edges = new Map<number, number>()
  private readonly first = new Int32Array(MAX_FLUID_SURFACE_VERTICES).fill(-1)
  private readonly second = new Int32Array(MAX_FLUID_SURFACE_VERTICES).fill(-1)
  private readonly points: Vec2[] = []

  constructor(private readonly grid: FluidSurfaceField, private readonly threshold: number) {}

  /** Add one cell segment using canonical edge IDs across grid neighbors. */
  join(cell: number, edgeA: number, edgeB: number): void {
    const u = this.vertex(cell, edgeA), v = this.vertex(cell, edgeB)
    this.connect(u, v)
    this.connect(v, u)
  }

  /** Walk the admitted cycle graph in row-major discovery order. */
  rings(): Vec2[][] {
    const visited = new Uint8Array(this.points.length)
    const rings: Vec2[][] = []
    for (let start = 0; start < this.points.length; start++) {
      if (visited[start]) continue
      const ring: Vec2[] = []
      let previous = -1, current = start
      do {
        if (current < 0 || visited[current] || this.first[current] < 0 || this.second[current] < 0) {
          throw new Error('Metaball contour did not close.')
        }
        visited[current] = 1
        ring.push(this.points[current])
        const next = this.first[current] === previous ? this.second[current] : this.first[current]
        previous = current
        current = next
      } while (current !== start)
      if (ring.length < 3) throw new Error('Metaball contour has fewer than three vertices.')
      rings.push(ring)
    }
    return rings
  }

  /** Grid-edge coordinate uses its top/left vertex as origin and alternating
   * horizontal/vertical parity. Interpolate the crossing then inset an
   * exact-iso tie slightly to prevent degree-four or zero-length junctions. */
  private vertex(cell: number, edge: number): number {
    const { columns, values, cellPx, firstColumn, firstRow, edgeInset } = this.grid
    const start = cell + (edge === 1 ? 1 : edge === 2 ? columns : 0)
    const vertical = edge === 1 || edge === 3
    const id = start * 2 + (vertical ? 1 : 0)
    const existing = this.edges.get(id)
    if (existing !== undefined) return existing
    const index = this.points.length
    if (index >= MAX_FLUID_SURFACE_VERTICES) throw new RangeError('Metaball outline exceeds its vertex capacity. Use a larger cell size.')
    const end = start + (vertical ? columns : 1)
    const exact = (this.threshold - values[start]) / (values[end] - values[start])
    const t = Math.max(edgeInset, Math.min(1 - edgeInset, exact))
    const x = (firstColumn + start % columns + (vertical ? 0 : t)) * cellPx
    const y = (firstRow + Math.floor(start / columns) + (vertical ? t : 0)) * cellPx
    this.points.push({ x: Math.fround(x), y: Math.fround(y) })
    this.edges.set(id, index)
    return index
  }

  /** Reject impossible branch/duplicate topology before walking cycles. */
  private connect(from: number, to: number): void {
    if (from === to || this.first[from] === to || this.second[from] === to || this.second[from] >= 0) {
      throw new Error('Metaball grid produced invalid contour connectivity.')
    }
    if (this.first[from] < 0) this.first[from] = to
    else this.second[from] = to
  }
}
