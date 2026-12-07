import { MAX_FLUID_PARTICLES } from './FluidLimits'

/**
 * Bounded 2D radius query over packed particle positions. The solver supplies
 * particles in ascending birth ID order. Cells use floor coordinates, including
 * negative positions, and local traversal is always row/column then birth ID.
 * Build borrows the position buffer until the next build. No per-query
 * allocations or silently truncated neighborhoods.
 */
export class FluidNeighbors {
  private readonly cellXs: Int32Array
  private readonly cellYs: Int32Array
  private readonly heads: Int32Array
  private readonly links: Int32Array
  private readonly mask: number
  private positions: Float64Array = new Float64Array(0)
  private count = 0
  private readonly supportSquared: number
  private candidateVisits = 0

  constructor(private readonly supportM: number, capacity: number, private readonly maxCandidateVisits = Infinity) {
    if (!Number.isFinite(supportM) || supportM <= 0 || !Number.isInteger(capacity) || capacity < 1 || capacity > MAX_FLUID_PARTICLES) {
      throw new RangeError('Invalid fluid neighbor grid capacity or support radius.')
    }
    const buckets = 2 ** Math.ceil(Math.log2(capacity * 2))
    this.cellXs = new Int32Array(buckets)
    this.cellYs = new Int32Array(buckets)
    this.heads = new Int32Array(buckets)
    this.links = new Int32Array(capacity)
    this.mask = buckets - 1
    this.supportSquared = supportM * supportM
  }

  /** Rebuild after every prediction/correction snapshot, sourcing only live slots. */
  build(positions: Float64Array, count: number): void {
    if (!Number.isInteger(count) || count < 0 || count > this.links.length || count * 2 > positions.length) {
      throw new RangeError('Invalid live fluid neighbor range.')
    }
    this.positions = positions
    this.count = count
    this.heads.fill(-1)
    for (let index = count - 1; index >= 0; index--) {
      const x = Math.floor(positions[index * 2] / this.supportM)
      const y = Math.floor(positions[index * 2 + 1] / this.supportM)
      if (!Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x) > 0x7ffffffd || Math.abs(y) > 0x7ffffffd) {
        throw new RangeError('Fluid positions exceed the neighbor coordinate range.')
      }
      const slot = this.slot(x, y)
      this.cellXs[slot] = x
      this.cellYs[slot] = y
      this.links[index] = this.heads[slot]
      this.heads[slot] = index
    }
  }

  /** Read exactly the live non-self neighbors with r < H into caller-owned scratch. */
  read(index: number, target: Uint32Array): number {
    if (!Number.isInteger(index) || index < 0 || index >= this.count || target.length < this.count - 1) {
      throw new RangeError('Invalid fluid neighbor query index or target.')
    }
    const px = this.positions[index * 2]
    const py = this.positions[index * 2 + 1]
    const cellX = Math.floor(px / this.supportM)
    const cellY = Math.floor(py / this.supportM)
    let count = 0
    let visits = 0
    for (let y = cellY - 1; y <= cellY + 1; y++) {
      for (let x = cellX - 1; x <= cellX + 1; x++) {
        for (let candidate = this.heads[this.slot(x, y)]; candidate >= 0; candidate = this.links[candidate]) {
          visits++
          if (candidate === index) continue
          const dx = px - this.positions[candidate * 2]
          const dy = py - this.positions[candidate * 2 + 1]
          if (dx * dx + dy * dy < this.supportSquared) target[count++] = candidate
        }
      }
    }
    this.candidateVisits += visits
    if (this.candidateVisits > this.maxCandidateVisits) throw new RangeError('Fluid neighbor query exceeds its candidate work budget.')
    return count
  }

  /** Exact cell match even when distinct coordinates hash to the same bucket. */
  private slot(x: number, y: number): number {
    let slot = (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77)) & this.mask
    while (this.heads[slot] >= 0 && (this.cellXs[slot] !== x || this.cellYs[slot] !== y)) slot = (slot + 1) & this.mask
    return slot
  }
}
