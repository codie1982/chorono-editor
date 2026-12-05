import { ParticleRandom } from '@/lib/particles/runtime/ParticleRandom'
import type { FluidBoundary, FluidRectM } from './FluidBoundary'

const MAX_EMITTER_SITES = 4096

/**
 * Schedules locations on a deterministic rest-spacing lattice inside the
 * emitter. Seed chooses the column phase of each row and the iteration start
 * for continuing births. A continuing birth must have one free site. Failed
 * admission is surfaced to the job and never silently drops mass or IDs.
 */
export class FluidEmission {
  private readonly sites: Float64Array
  private readonly random: ParticleRandom
  private readonly clearanceSquared: number

  constructor(rect: FluidRectM, spacing: number, seed: number, boundary: FluidBoundary) {
    const columns = Math.max(1, Math.floor(rect.width / spacing + 1e-9))
    const rows = Math.max(1, Math.floor(rect.height / spacing + 1e-9))
    if (columns * rows > MAX_EMITTER_SITES) throw new RangeError('Fluid emitter exceeds its site capacity.')
    this.random = new ParticleRandom(seed)
    this.clearanceSquared = (.5 * spacing) ** 2
    const points: number[] = []
    const phase = Math.floor(this.random.next() * columns)
    for (let row = 0; row < rows; row++) {
      const y = rect.y + rect.height / 2 + (row - (rows - 1) / 2) * spacing
      for (let column = 0; column < columns; column++) {
        const x = rect.x + rect.width / 2 + ((column + phase) % columns - (columns - 1) / 2) * spacing
        if (boundary.allows(x, y)) points.push(x, y)
      }
    }
    this.sites = Float64Array.from(points)
  }

  get count() { return this.sites.length / 2 }

  /** Initial order is increasing row, then seeded cyclic column order. */
  x(site: number) { return this.sites[site * 2] }
  y(site: number) { return this.sites[site * 2 + 1] }

  /** Find a site unoccupied by a live particle's half-spacing exclusion disk. */
  next(positions: Float64Array, count: number): number {
    const first = Math.floor(this.random.next() * this.count)
    for (let offset = 0; offset < this.count; offset++) {
      const site = (first + offset) % this.count
      if (this.isFree(site, positions, count)) return site
    }
    throw new RangeError('Fluid emitter has no free particle site. Enlarge it or reduce the emission rate.')
  }

  private isFree(site: number, positions: Float64Array, count: number): boolean {
    const x = this.x(site)
    const y = this.y(site)
    for (let index = 0; index < count * 2; index += 2) {
      const dx = positions[index] - x
      const dy = positions[index + 1] - y
      if (dx * dx + dy * dy < this.clearanceSquared) return false
    }
    return true
  }
}

/** Closed-box segment query for a center crossing a drain between solver
 * states. Degenerate single-point motion inside the drain still drains. */
export function crossesFluidDrain(rect: FluidRectM, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0
  const dy = y1 - y0
  if ((!dx && (x0 < rect.x || x0 > rect.x + rect.width)) || (!dy && (y0 < rect.y || y0 > rect.y + rect.height))) return false
  const ax = dx ? (rect.x - x0) / dx : -Infinity
  const bx = dx ? (rect.x + rect.width - x0) / dx : Infinity
  const ay = dy ? (rect.y - y0) / dy : -Infinity
  const by = dy ? (rect.y + rect.height - y0) / dy : Infinity
  return Math.max(0, Math.min(ax, bx), Math.min(ay, by)) <= Math.min(1, Math.max(ax, bx), Math.max(ay, by))
}
