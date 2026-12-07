import type { GasGrid } from './GasGrid'

const TRACE_INSET = 1e-7

/**
 * Bounded RK2 semi-Lagrangian backtracing on the shared MAC masks.
 * Coordinates are in grid spacings inside transport. U/V samples are m/s.
 * The boundary DDA uses the same open faces as pressure, stopping at closed
 * faces and exact ties in deterministic X-first order. Scalars sample fluid
 * cells reachable across those faces. Open top receives zero smoke and
 * zero temperature offset from ambient.
 * https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf
 */
export class GasTransport {
  private x = 0
  private y = 0

  constructor(private readonly grid: GasGrid) {}

  /** Advect one paired MAC velocity snapshot into non-aliasing destinations. */
  velocity(u: Float64Array, v: Float64Array, nextU: Float64Array, nextV: Float64Array, seconds: number): void {
    const { grid } = this
    const { columns, rows } = grid
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const index = grid.uIndex(column, row)
        let value = 0
        if (grid.openU[index]) {
          this.departure(column, row + .5, u, v, seconds)
          value = this.readU(u, this.x, this.y)
        }
        nextU[index] = value
      }
    }
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = grid.vIndex(column, row)
        let value = 0
        if (grid.openV[index]) {
          this.departure(column + .5, row, u, v, seconds)
          value = this.readV(v, this.x, this.y)
        }
        nextV[index] = value
      }
    }
  }

  /** Advect centered nonnegative offsets using the same trajectory for all
   * supplied scalars. Caller chooses how many physical channels to carry. */
  scalars(sources: readonly Float64Array[], destinations: readonly Float64Array[],
    u: Float64Array, v: Float64Array, seconds: number): void {
    for (let row = 0; row < this.grid.rows; row++) {
      for (let column = 0; column < this.grid.columns; column++) {
        const index = row * this.grid.columns + column
        if (this.grid.fluid[index]) {
          this.departure(column + .5, row + .5, u, v, seconds)
          this.sampleScalars(sources, destinations, index)
        } else {
          for (const destination of destinations) destination[index] = 0
        }
      }
    }
  }

  /** Backtrace in grid coordinates. Sample the frozen velocity snapshot
   * at the half-step, then sweep from the original point to the RK2 endpoint. */
  private departure(x: number, y: number, u: Float64Array, v: Float64Array, seconds: number): void {
    const sx = seconds / this.grid.dx, sy = seconds / this.grid.dy
    this.clip(x, y, -.5 * sx * this.readU(u, x, y), -.5 * sy * this.readV(v, x, y))
    this.clip(x, y, -sx * this.readU(u, this.x, this.y), -sy * this.readV(v, this.x, this.y))
  }

  /** Grid DDA with a margin only at blocked faces. An open upper face
   * can trace out of the domain to ambient without wrapping side walls. */
  private clip(x: number, y: number, dx: number, dy: number): void {
    const { grid } = this
    this.x = x + dx
    this.y = y + dy
    const sx = Math.sign(dx), sy = Math.sign(dy)
    let column = startCell(x, dx, grid.columns)
    let row = startCell(y, dy, grid.rows)
    let tx = sx ? (column + Number(sx > 0) - x) / dx : Infinity
    let ty = sy ? (row + Number(sy > 0) - y) / dy : Infinity
    while (Math.min(tx, ty) <= 1) {
      const horizontal = tx <= ty
      const open = horizontal ? grid.openU[grid.uIndex(column + Number(sx > 0), row)]
        : grid.openV[grid.vIndex(column, row + Number(sy > 0))]
      if (!open) {
        const fraction = Math.max(0, (horizontal ? tx : ty) - TRACE_INSET)
        this.x = x + dx * fraction
        this.y = y + dy * fraction
        return
      }
      if (horizontal) {
        column += sx
        tx += 1 / Math.abs(dx)
      } else {
        row += sy
        if (row < 0) return
        ty += 1 / Math.abs(dy)
      }
    }
  }

  /** Four samples and their normalizing weights are shared across channels.
   * Neighbor membership also rejects diagonal interpolation across a wall. */
  private sampleScalars(sources: readonly Float64Array[], destinations: readonly Float64Array[], index: number): void {
    const { columns, rows } = this.grid
    if (this.y < 0) {
      for (const destination of destinations) destination[index] = 0
      return
    }
    const x = clamp(this.x - .5, columns - 1), y = clamp(this.y - .5, rows - 1)
    const col = Math.floor(x), row = Math.floor(y)
    const nextCol = Math.min(columns - 1, col + 1), nextRow = Math.min(rows - 1, row + 1)
    const anchorCol = Math.floor(clamp(this.x, columns - 1)), anchorRow = Math.floor(clamp(this.y, rows - 1))
    const fx = x - col, fy = y - row
    const a = this.accessible(anchorCol, anchorRow, col, row) ? (1 - fx) * (1 - fy) : 0
    const b = this.accessible(anchorCol, anchorRow, nextCol, row) ? fx * (1 - fy) : 0
    const c = this.accessible(anchorCol, anchorRow, col, nextRow) ? (1 - fx) * fy : 0
    const d = this.accessible(anchorCol, anchorRow, nextCol, nextRow) ? fx * fy : 0
    const total = a + b + c + d
    const i = row * columns, j = nextRow * columns
    for (let channel = 0; channel < sources.length; channel++) {
      const field = sources[channel]
      destinations[channel][index] = total > 0 ? (a * field[i + col] + b * field[i + nextCol]
        + c * field[j + col] + d * field[j + nextCol]) / total : 0
    }
  }

  /** Only cells on the same side of the sampled wall contribute. */
  private accessible(x: number, y: number, i: number, j: number): boolean {
    const { grid } = this
    if (!grid.fluid[j * grid.columns + i]) return false
    if (x === i && y === j) return true
    if (y === j) return !!grid.openU[grid.uIndex(Math.max(x, i), y)]
    if (x === i) return !!grid.openV[grid.vIndex(x, Math.max(y, j))]
    const u = Math.max(x, i), v = Math.max(y, j)
    return !!(grid.openU[grid.uIndex(u, y)] && grid.openV[grid.vIndex(i, v)]
      || grid.openV[grid.vIndex(x, v)] && grid.openU[grid.uIndex(u, j)])
  }

  private readU(u: Float64Array, x: number, y: number): number {
    return bilinear(u, this.grid.columns + 1, this.grid.rows, x, y - .5)
  }

  private readV(v: Float64Array, x: number, y: number): number {
    return bilinear(v, this.grid.columns, this.grid.rows + 1, x - .5, y)
  }
}

/** A trace starting exactly on a face belongs to the receiving cell. */
function startCell(origin: number, direction: number, count: number): number {
  return clamp(Math.floor(origin - (direction < 0 ? TRACE_INSET : 0)), count - 1)
}

function clamp(value: number, maximum: number): number {
  return Math.max(0, Math.min(maximum, value))
}

function bilinear(values: Float64Array, width: number, height: number, x: number, y: number): number {
  x = clamp(x, width - 1)
  y = clamp(y, height - 1)
  const col = Math.floor(x), row = Math.floor(y)
  const right = Math.min(width - 1, col + 1), bottom = Math.min(height - 1, row + 1)
  const fx = x - col, fy = y - row
  return (1 - fy) * ((1 - fx) * values[row * width + col] + fx * values[row * width + right])
    + fy * ((1 - fx) * values[bottom * width + col] + fx * values[bottom * width + right])
}
