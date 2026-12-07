import { Xpbd2DColliderQueries } from '../xpbd/collisions'
import type { Xpbd2DCollider } from '../xpbd'
import type { GasSimulationInput } from './GasSimulation'

export interface GasRectM {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * Immutable world-metre MAC grid. Pressure and scalars live at cell centers,
 * U at vertical faces and V at horizontal faces. Only common open faces
 * connect cells. Static colliders stamp center class and close faces crossed
 * by their geometry, including thin colliders between two centers.
 */
export class GasGrid {
  readonly rows: number
  readonly columns: number
  readonly count: number
  readonly dx: number
  readonly dy: number
  readonly originX: number
  readonly originY: number
  readonly fluid: Uint8Array
  readonly openU: Uint8Array
  readonly openV: Uint8Array
  readonly openTop: boolean
  readonly emitter: Float64Array
  readonly emitterArea: number
  readonly clippedEmitterFraction: number

  constructor(input: Pick<GasSimulationInput, 'domain' | 'columns' | 'rows' | 'openTop' | 'colliders' | 'emitter'>) {
    const { rows, columns, domain } = input
    this.rows = rows
    this.columns = columns
    this.count = rows * columns
    this.dx = domain.width / columns
    this.dy = domain.height / rows
    this.originX = domain.x
    this.originY = domain.y
    this.openTop = input.openTop
    this.fluid = new Uint8Array(this.count)
    this.openU = new Uint8Array((columns + 1) * rows)
    this.openV = new Uint8Array(columns * (rows + 1))
    this.emitter = new Float64Array(this.count)
    this.rasterize(input.colliders)
    this.emitterArea = this.rasterizeEmitter(input.emitter)
    const total = input.emitter.width * input.emitter.height
    this.clippedEmitterFraction = Math.min(1, Math.max(0, 1 - this.emitterArea / total))
  }

  /** Index of a vertical face given integer grid row and face column. */
  uIndex(column: number, row: number) { return row * (this.columns + 1) + column }

  /** Index of a horizontal face given integer grid face row and column. */
  vIndex(column: number, row: number) { return row * this.columns + column }

  /** +Y down: divergence of the same face velocities the projection corrects. */
  divergence(u: Float64Array, v: Float64Array, column: number, row: number): number {
    const a = this.uIndex(column, row), b = this.vIndex(column, row)
    return (u[a + 1] - u[a]) / this.dx + (v[b + this.columns] - v[b]) / this.dy
  }

  /** Cell-relative boundary classification is frozen for the whole bake. */
  private rasterize(colliders: readonly Xpbd2DCollider[]): void {
    const { fluid, columns, rows, openU, openV, originX, originY, dx, dy } = this
    const queries = new Xpbd2DColliderQueries(colliders, 0)
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = originX + (column + .5) * dx, y = originY + (row + .5) * dy
        fluid[row * columns + column] = Number(!insideCollider(queries, x, y))
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let column = 1; column < columns; column++) {
        const cell = row * columns + column
        if (!fluid[cell - 1] || !fluid[cell]) continue
        const x = originX + (column - .5) * dx, y = originY + (row + .5) * dy
        openU[this.uIndex(column, row)] = Number(unobstructed(queries, x, y, dx, 0))
      }
    }
    for (let row = Number(!this.openTop); row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const cell = row * columns + column
        if (!fluid[cell] || row > 0 && !fluid[cell - columns]) continue
        const x = originX + (column + .5) * dx, y = originY + (row + .5) * dy
        openV[cell] = Number(unobstructed(queries, x, y, 0, -dy * (row === 0 ? .5 : 1)))
      }
    }
  }

  /** Integrate the exact rectangular overlap of each admitted fluid cell.
   * Density and heat rates are spatially averaged into centered cells. */
  private rasterizeEmitter(rect: GasRectM): number {
    const { columns, rows, fluid, originX, originY, dx, dy } = this
    let area = 0
    for (let row = 0; row < rows; row++) {
      const y = originY + row * dy
      const height = Math.max(0, Math.min(y + dy, rect.y + rect.height) - Math.max(y, rect.y))
      if (!height) continue
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column
        if (!fluid[index]) continue
        const x = originX + column * dx
        const width = Math.max(0, Math.min(x + dx, rect.x + rect.width) - Math.max(x, rect.x))
        const cellArea = width * height
        this.emitter[index] = Math.min(1, cellArea / (dx * dy))
        area += cellArea
      }
    }
    return area
  }
}

/** Exact signed collider inclusion at a sampled cell center. */
function insideCollider(queries: Xpbd2DColliderQueries, x: number, y: number): boolean {
  for (let index = 0; index < queries.count; index++) if (queries.at(index, x, y).gap <= 0) return true
  return false
}

/** Sweep center-to-center. Shared contact queries stop at thin rotated walls
 * that cannot otherwise be sampled from either adjacent cell center. */
function unobstructed(queries: Xpbd2DColliderQueries, x: number, y: number, dx: number, dy: number): boolean {
  if (!queries.count) return true
  const result = queries.sweep(x, y, dx, dy)
  return Math.hypot(result.x - x - dx, result.y - y - dy) <= 1e-8 * Math.hypot(dx, dy)
}
