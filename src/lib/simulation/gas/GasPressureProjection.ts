import type { GasGrid } from './GasGrid'

const PRESSURE_TOLERANCE = 1e-8
const ABSOLUTE_DIVERGENCE = 1e-12
const MAX_PRESSURE_ITERATIONS = 512

interface GasProjectionMetrics {
  readonly divergenceBefore: number
  readonly divergenceAfter: number
  readonly relativePressureResidual: number
}

interface PressureIsland {
  readonly cells: readonly number[]
  readonly vented: boolean
}

/**
 * Matched MAC divergence/gradient and preconditioned conjugate gradient.
 * Solve (-D G)q = -D u* with q=dt p/ρ_air (m²/s), then u=u*−Gq.
 * Solid/outside faces have zero normal velocity. Open top sees q=0 one
 * half-cell away. Each entirely closed component has an independent gauge.
 * Handbook v1.1 pp.31–33 and Bridson & Müller-Fischer, section 4.3
 * https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf
 */
export class GasPressureProjection {
  private readonly west: Int32Array
  private readonly east: Int32Array
  private readonly north: Int32Array
  private readonly south: Int32Array
  private readonly diagonal: Float64Array
  private readonly pressure: Float64Array
  private readonly residual: Float64Array
  private readonly direction: Float64Array
  private readonly product: Float64Array
  private readonly islands: readonly PressureIsland[]
  private readonly active: readonly number[]
  private readonly inverseDxSquared: number
  private readonly inverseDySquared: number
  private readonly fluidCount: number

  constructor(private readonly grid: GasGrid) {
    const { count, dx, dy } = grid
    this.inverseDxSquared = 1 / (dx * dx)
    this.inverseDySquared = 1 / (dy * dy)
    this.west = new Int32Array(count).fill(-1)
    this.east = new Int32Array(count).fill(-1)
    this.north = new Int32Array(count).fill(-1)
    this.south = new Int32Array(count).fill(-1)
    this.diagonal = new Float64Array(count)
    this.pressure = new Float64Array(count)
    this.residual = new Float64Array(count)
    this.direction = new Float64Array(count)
    this.product = new Float64Array(count)
    this.assemble()
    this.islands = this.findIslands()
    const active: number[] = []
    let countFluid = 0
    for (const island of this.islands) {
      countFluid += island.cells.length
      for (let i = island.vented ? 0 : 1; i < island.cells.length; i++) active.push(island.cells[i])
    }
    this.active = active.sort((a, b) => a - b)
    this.fluidCount = countFluid
  }

  /** Project in place, validating flux before pressure. Per-iteration budget
   * accounting is delegated to the bounded fixed-step simulation owner. */
  project(u: Float64Array, v: Float64Array, charge: (work: number) => void = () => {}): GasProjectionMetrics {
    const before = this.readRightHandSide(u, v)
    this.assertStaticFaces(u, v)
    if (before <= ABSOLUTE_DIVERGENCE) return { divergenceBefore: before, divergenceAfter: before, relativePressureResidual: 0 }
    this.pressure.fill(0)
    this.solve(charge)
    this.correct(u, v)
    const after = this.measure(u, v)
    const relative = after / before
    if (!Number.isFinite(relative) || relative > 1e-4) {
      throw new RangeError('Gas pressure could not meet the relative residual tolerance.')
    }
    return { divergenceBefore: before, divergenceAfter: after, relativePressureResidual: relative }
  }

  /** Each open internal face contributes equal neighbor and diagonal terms.
   * A fixed-pressure open face contributes its half-cell diagonal term. */
  private assemble(): void {
    const { grid, inverseDxSquared: ix, inverseDySquared: iy } = this
    const { columns, rows, openU, openV, fluid } = grid
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const cell = row * columns + column
        if (!fluid[cell]) continue
        const u = grid.uIndex(column, row)
        if (openU[u]) { this.west[cell] = cell - 1; this.diagonal[cell] += ix }
        if (openU[u + 1]) { this.east[cell] = cell + 1; this.diagonal[cell] += ix }
        if (openV[cell] && row === 0) this.diagonal[cell] += 2 * iy
        if (openV[cell] && row > 0) { this.north[cell] = cell - columns; this.diagonal[cell] += iy }
        if (openV[cell + columns]) { this.south[cell] = cell + columns; this.diagonal[cell] += iy }
      }
    }
  }

  /** Build connected fluid components once so a barrier never makes the
   * pressure system singular through an ungauged closed compartment. */
  private findIslands(): PressureIsland[] {
    const seen = new Uint8Array(this.grid.count)
    const islands: PressureIsland[] = []
    for (let start = 0; start < this.grid.count; start++) {
      if (seen[start] || !this.grid.fluid[start]) continue
      const cells = [start]
      let vented = false
      seen[start] = 1
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i]
        if (cell < this.grid.columns && this.grid.openV[cell]) vented = true
        for (const next of [this.west[cell], this.east[cell], this.north[cell], this.south[cell]]) {
          if (next < 0 || seen[next]) continue
          seen[next] = 1
          cells.push(next)
        }
      }
      islands.push({ cells, vented })
    }
    return islands
  }

  /** Verify per-component closed net flux, allowing only roundoff from
   * telescoping interior face differences. The omitted gauge RHS is zero. */
  private readRightHandSide(u: Float64Array, v: Float64Array): number {
    let globalSquared = 0
    for (const island of this.islands) {
      let total = 0, magnitude = 0
      for (const cell of island.cells) {
        const column = cell % this.grid.columns, row = Math.floor(cell / this.grid.columns)
        const divergence = this.grid.divergence(u, v, column, row)
        if (!Number.isFinite(divergence)) throw new RangeError('Gas face velocity became nonfinite.')
        this.residual[cell] = -divergence
        globalSquared += divergence * divergence
        total += divergence
        magnitude += Math.abs(divergence)
      }
      if (!island.vented) {
        if (Math.abs(total) > 1e-11 * Math.max(1, magnitude)) {
          throw new RangeError('SIM_BOUNDARY_FLUX_INCOMPATIBLE: A closed gas compartment has nonzero net boundary flux.')
        }
        this.residual[island.cells[0]] = 0
      }
    }
    return Math.sqrt(globalSquared / Math.max(1, this.fluidCount))
  }

  /** A prescribed nonzero static wall normal is outside this solver profile,
   * even when its simultaneous inflow and outflow happen to cancel. */
  private assertStaticFaces(u: Float64Array, v: Float64Array): void {
    if (u.some((velocity, index) => !this.grid.openU[index] && velocity !== 0)
      || v.some((velocity, index) => !this.grid.openV[index] && velocity !== 0)) {
      throw new RangeError('Gas static wall faces require zero normal velocity.')
    }
  }

  /** Jacobi-preconditioned CG on the symmetric positive operator after
   * removing the closed-component gauge rows. Work has an explicit cap. */
  private solve(charge: (work: number) => void): void {
    const { active, residual, direction, diagonal, pressure, product } = this
    let initialSquared = 0, rz = 0
    for (const i of active) {
      direction[i] = residual[i] / diagonal[i]
      initialSquared += residual[i] * residual[i]
      rz += residual[i] * direction[i]
    }
    const target = Math.max(ABSOLUTE_DIVERGENCE ** 2, initialSquared * PRESSURE_TOLERANCE ** 2)
    if (initialSquared <= target) return
    for (let iteration = 0; iteration < MAX_PRESSURE_ITERATIONS; iteration++) {
      charge(active.length)
      let denominator = 0
      for (const i of active) {
        product[i] = this.applyOperator(i, direction)
        denominator += product[i] * direction[i]
      }
      if (!(denominator > 0) || !Number.isFinite(denominator)) throw new RangeError('Gas pressure matrix lost positive definiteness.')
      const alpha = rz / denominator
      let squared = 0, nextRz = 0
      for (const i of active) {
        pressure[i] += alpha * direction[i]
        residual[i] -= alpha * product[i]
        squared += residual[i] * residual[i]
        nextRz += residual[i] * residual[i] / diagonal[i]
      }
      if (squared <= target) return
      const beta = nextRz / rz
      for (const i of active) direction[i] = residual[i] / diagonal[i] + beta * direction[i]
      rz = nextRz
    }
    throw new RangeError('Gas pressure exceeded its iteration budget.')
  }

  /** Multiply the four-point stencil, with excluded gauges fixed at zero. */
  private applyOperator(cell: number, pressure: Float64Array): number {
    return this.diagonal[cell] * pressure[cell]
      - this.inverseDxSquared * ((pressure[this.west[cell]] ?? 0) + (pressure[this.east[cell]] ?? 0))
      - this.inverseDySquared * ((pressure[this.north[cell]] ?? 0) + (pressure[this.south[cell]] ?? 0))
  }

  /** Update only the faces present in the matched divergence operator. */
  private correct(u: Float64Array, v: Float64Array): void {
    const { grid, pressure } = this
    const { columns, rows, dx, dy } = grid
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const cell = row * columns + column, faceU = grid.uIndex(column, row)
        if (grid.openU[faceU]) u[faceU] -= (pressure[cell] - pressure[cell - 1]) / dx
        if (grid.openV[cell]) {
          const gradient = row === 0 ? 2 * pressure[cell] / dy : (pressure[cell] - pressure[cell - columns]) / dy
          v[cell] -= gradient
        }
      }
    }
  }

  /** RMS realized divergence over all liquid-free gas cells, including gauges. */
  private measure(u: Float64Array, v: Float64Array): number {
    let squared = 0
    for (const { cells } of this.islands) {
      for (const cell of cells) {
        const divergence = this.grid.divergence(u, v, cell % this.grid.columns, Math.floor(cell / this.grid.columns))
        squared += divergence * divergence
      }
    }
    return Math.sqrt(squared / Math.max(1, this.fluidCount))
  }
}
