import { Xpbd2DColliderQueries } from '../xpbd/collisions'
import type { Xpbd2DCollider } from '../xpbd'
import type { FluidKernel } from './FluidKernel'

export interface FluidRectM {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const MAX_FLUID_BOUNDARY_SITES = 262_144
export const MAX_FLUID_COLLIDERS = 32

/** Fixed tank and one-way static obstacles. Radius is half the rest spacing.
 * A bounded, anchored rest-spacing lattice fills inaccessible center space
 * with static density samples. The tank and obstacles share one occupancy
 * predicate, so neither corners nor overlaps count a sample twice. */
export class FluidBoundary {
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
  readonly radius: number
  private readonly obstacles: Xpbd2DColliderQueries
  private readonly occupied: Uint8Array
  private readonly originX: number
  private readonly originY: number
  private readonly columns: number
  private readonly rows: number
  private readonly result = { x: 0, y: 0 }
  private readonly density = { weight: 0, gradientX: 0, gradientY: 0 }

  constructor(bounds: FluidRectM, private readonly spacing: number, colliders: readonly Xpbd2DCollider[]) {
    this.radius = spacing / 2
    this.minX = bounds.x + this.radius
    this.minY = bounds.y + this.radius
    this.maxX = bounds.x + bounds.width - this.radius
    this.maxY = bounds.y + bounds.height - this.radius
    this.originX = bounds.x - 2 * spacing
    this.originY = bounds.y - 2 * spacing
    this.columns = Math.ceil(bounds.width / spacing) + 6
    this.rows = Math.ceil(bounds.height / spacing) + 6
    if (this.columns * this.rows > MAX_FLUID_BOUNDARY_SITES) throw new RangeError('Fluid tank exceeds its boundary grid capacity.')
    if (colliders.length > MAX_FLUID_COLLIDERS) throw new RangeError('Fluid tank exceeds its static collider capacity.')
    this.obstacles = new Xpbd2DColliderQueries(colliders, this.radius)
    this.occupied = new Uint8Array(this.columns * this.rows)
    for (let row = 0; row < this.rows; row++) {
      const y = this.originY + row * spacing
      for (let column = 0; column < this.columns; column++) {
        const x = this.originX + column * spacing
        if (!this.allows(x, y)) this.occupied[row * this.columns + column] = 1
      }
    }
  }

  /** A center on a wall or collider surface may remain stationary. */
  allows(x: number, y: number): boolean {
    if (x < this.minX || x > this.maxX || y < this.minY || y > this.maxY) return false
    for (let index = 0; index < this.obstacles.count; index++) {
      if (this.obstacles.at(index, x, y).gap < 0) return false
    }
    return true
  }

  /** Resolve precise swept obstacle contact and center bounds. Results borrow
   * scratch until the next call. Incompatible overlapping constraints fail
   * explicitly if projection cannot reduce penetration below 1% of radius. */
  move(x: number, y: number, dx: number, dy: number): Readonly<{ x: number; y: number }> {
    const predicted = this.obstacles.sweep(x, y, dx, dy)
    let nextX = predicted.x
    let nextY = predicted.y
    for (let pass = 0; pass < 8; pass++) {
      nextX = clamp(nextX, this.minX, this.maxX)
      nextY = clamp(nextY, this.minY, this.maxY)
      let penetrates = false
      for (let index = 0; index < this.obstacles.count; index++) {
        const { gap, nx, ny } = this.obstacles.at(index, nextX, nextY)
        if (gap < 0) {
          nextX -= gap * nx
          nextY -= gap * ny
          penetrates = true
        }
      }
      if (!penetrates) break
    }
    this.result.x = clamp(nextX, this.minX, this.maxX)
    this.result.y = clamp(nextY, this.minY, this.maxY)
    for (let index = 0; index < this.obstacles.count; index++) {
      if (this.obstacles.at(index, this.result.x, this.result.y).gap < -this.radius * .01) {
        throw new RangeError('Overlapping fluid boundaries leave a particle outside the admitted contact tolerance.')
      }
    }
    return this.result
  }

  /** Include all fixed sample weights and center gradients within H. Quantities
   * are unscaled W and ∇W sums, borrowed until the next density query. */
  sample(x: number, y: number, kernel: FluidKernel): Readonly<typeof this.density> {
    const h = kernel.supportM
    const firstX = Math.max(0, Math.ceil((x - h - this.originX) / this.spacing))
    const firstY = Math.max(0, Math.ceil((y - h - this.originY) / this.spacing))
    const lastX = Math.min(this.columns - 1, Math.floor((x + h - this.originX) / this.spacing))
    const lastY = Math.min(this.rows - 1, Math.floor((y + h - this.originY) / this.spacing))
    let weight = 0
    let gradientX = 0
    let gradientY = 0
    for (let row = firstY; row <= lastY; row++) {
      const dy = y - (this.originY + row * this.spacing)
      for (let column = firstX; column <= lastX; column++) {
        if (!this.occupied[row * this.columns + column]) continue
        const dx = x - (this.originX + column * this.spacing)
        const distanceSquared = dx * dx + dy * dy
        weight += kernel.weight(distanceSquared)
        const factor = kernel.gradientFactor(distanceSquared)
        gradientX += dx * factor
        gradientY += dy * factor
      }
    }
    this.density.weight = weight
    this.density.gradientX = gradientX
    this.density.gradientY = gradientY
    return this.density
  }
}

/** The rectangles are validated before projection, including finite ends. */
function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}
