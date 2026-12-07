import type { FluidBoundary } from './FluidBoundary'
import { FluidKernel, latticeAreaM2 } from './FluidKernel'
import { FluidNeighbors } from './FluidNeighbors'

const COMPRESSION_EPSILON = 1e-9
const MAX_CANDIDATE_VISITS = 160_000_000

/**
 * Equal geometric-weight Position Based Fluids, handbook v1.1 pp. 29–30.
 * Snapshot A computes every lambda, then Snapshot A computes every
 * correction, then corrections are swept/projected together. Static samples
 * add only a center gradient and never receive a multiplier or move.
 * The unilateral constraint ignores under-density at free surfaces.
 */
export class FluidDensityConstraints {
  private readonly grid: FluidNeighbors
  private readonly kernel: FluidKernel
  private readonly neighbors: Uint32Array
  private readonly lambdas: Float64Array
  private readonly fixedGradients: Float64Array
  private readonly changes: Float64Array
  private readonly areaM2: number
  private readonly epsilon: number
  private readonly maximumMove: number
  private readonly selfWeight: number

  constructor(spacingM: number, capacity: number, private readonly boundary: FluidBoundary) {
    this.kernel = new FluidKernel(2 * spacingM)
    this.grid = new FluidNeighbors(this.kernel.supportM, capacity, MAX_CANDIDATE_VISITS)
    this.neighbors = new Uint32Array(capacity)
    this.lambdas = new Float64Array(capacity)
    this.fixedGradients = new Float64Array(capacity * 2)
    this.changes = new Float64Array(capacity * 2)
    this.areaM2 = latticeAreaM2(spacingM)
    this.epsilon = .01 / (spacingM * spacingM)
    this.maximumMove = spacingM / 4
    this.selfWeight = this.kernel.weight(0)
  }

  /** Solve bounded position corrections; zero separation has zero gradient. */
  solve(positions: Float64Array, count: number, iterations: number): void {
    for (let iteration = 0; iteration < iterations; iteration++) {
      if (this.evaluate(positions, count, true) <= 1 + COMPRESSION_EPSILON) break
      this.writeCorrections(positions, count)
      for (let index = 0; index < count * 2; index += 2) {
        if (this.changes[index] === 0 && this.changes[index + 1] === 0) continue
        const point = this.boundary.move(positions[index], positions[index + 1], this.changes[index], this.changes[index + 1])
        positions[index] = point.x
        positions[index + 1] = point.y
      }
    }
  }

  /** Maximum realized density ratio on the completed live positions. */
  measure(positions: Float64Array, count: number): number {
    return this.evaluate(positions, count, false)
  }

  /** ∇x_i Ci is the sum of the neighbor and wall gradients; each other
   * movable DOF has its individual opposite gradient in the denominator. */
  private evaluate(positions: Float64Array, count: number, writeMultipliers: boolean): number {
    this.grid.build(positions, count)
    let maximum = 0
    for (let index = 0; index < count; index++) {
      const offset = index * 2
      const x = positions[offset]
      const y = positions[offset + 1]
      const fixed = this.boundary.sample(x, y, this.kernel)
      let weight = this.selfWeight + fixed.weight
      let centerGradientX = fixed.gradientX * this.areaM2
      let centerGradientY = fixed.gradientY * this.areaM2
      let sumGradientSquared = 0
      const neighbors = this.grid.read(index, this.neighbors)
      for (let neighbor = 0; neighbor < neighbors; neighbor++) {
        const other = 2 * this.neighbors[neighbor]
        const dx = x - positions[other]
        const dy = y - positions[other + 1]
        const distanceSquared = dx * dx + dy * dy
        weight += this.kernel.weight(distanceSquared)
        if (!writeMultipliers) continue
        const factor = this.kernel.gradientFactor(distanceSquared) * this.areaM2
        const gradientX = dx * factor
        const gradientY = dy * factor
        centerGradientX += gradientX
        centerGradientY += gradientY
        sumGradientSquared += gradientX * gradientX + gradientY * gradientY
      }
      const densityRatio = this.areaM2 * weight
      maximum = Math.max(maximum, densityRatio)
      if (!writeMultipliers) continue
      const compression = Math.max(0, densityRatio - 1)
      const denominator = sumGradientSquared + centerGradientX * centerGradientX + centerGradientY * centerGradientY + this.epsilon
      this.lambdas[index] = -compression / denominator
      this.fixedGradients[offset] = fixed.gradientX * this.areaM2
      this.fixedGradients[offset + 1] = fixed.gradientY * this.areaM2
    }
    return maximum
  }

  /** Δxi is the sum of adjacent liquid multipliers and its own wall term.
   * A quarter-spacing cap bounds the positional correction per iteration. */
  private writeCorrections(positions: Float64Array, count: number): void {
    for (let index = 0; index < count; index++) {
      const offset = 2 * index
      const x = positions[offset]
      const y = positions[offset + 1]
      const lambda = this.lambdas[index]
      let moveX = lambda * this.fixedGradients[offset]
      let moveY = lambda * this.fixedGradients[offset + 1]
      const neighbors = this.grid.read(index, this.neighbors)
      for (let neighbor = 0; neighbor < neighbors; neighbor++) {
        const other = this.neighbors[neighbor]
        const dx = x - positions[other * 2]
        const dy = y - positions[other * 2 + 1]
        const distanceSquared = dx * dx + dy * dy
        const factor = this.areaM2 * (lambda + this.lambdas[other]) * this.kernel.gradientFactor(distanceSquared)
        moveX += dx * factor
        moveY += dy * factor
      }
      const scale = Math.min(1, this.maximumMove / Math.hypot(moveX, moveY))
      this.changes[offset] = moveX * scale
      this.changes[offset + 1] = moveY * scale
    }
  }
}
