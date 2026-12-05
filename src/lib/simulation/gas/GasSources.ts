import { environmentAccelerationContains2D } from '../SceneEnvironment2D'
import type { GasGrid } from './GasGrid'
import type { GasSimulationInput } from './GasSimulation'

const INLET_RESPONSE_PER_SECOND = 12

/** Deterministic source/force coupling for the planar gas solver. State
 * uses a temperature deviation from ambient. All accelerations are SI. */
export class GasSources {
  private readonly gravityX: number
  private readonly gravityY: number
  private readonly baseForceU: Float64Array
  private readonly baseForceV: Float64Array
  private readonly upU: Float64Array
  private readonly upV: Float64Array

  constructor(private readonly input: GasSimulationInput, private readonly grid: GasGrid) {
    const gravityOverride = input.fields.some(field => field.kind === 'gravity')
    this.gravityX = gravityOverride ? 0 : input.gravity.x
    this.gravityY = gravityOverride ? 0 : input.gravity.y
    this.baseForceU = new Float64Array(grid.openU.length)
    this.baseForceV = new Float64Array(grid.openV.length)
    this.upU = new Float64Array(grid.openU.length)
    this.upV = new Float64Array(grid.openV.length)
    for (let row = 0; row < grid.rows; row++) {
      for (let column = 1; column < grid.columns; column++) {
        const face = grid.uIndex(column, row)
        if (grid.openU[face]) this.prepareFace(column, row + .5, 'x', face, this.baseForceU, this.upU)
      }
    }
    for (let row = 0; row < grid.rows; row++) {
      for (let column = 0; column < grid.columns; column++) {
        const face = grid.vIndex(column, row)
        if (grid.openV[face]) this.prepareFace(column + .5, row, 'y', face, this.baseForceV, this.upV)
      }
    }
  }

  /** Exact local integrating factor for fixed emission and scalar loss over
   * one substep. Gross injected smoke is tracked independently of decay. */
  injectAndDecay(smoke: Float64Array, heat: Float64Array, dt: number): void {
    const { emitter, smokeDecay, cooling } = this.input
    const densityLoss = Math.exp(-smokeDecay * dt), heatLoss = Math.exp(-cooling * dt)
    const seedSmoke = emitter.smokePerSecond * integral(smokeDecay, dt)
    const seedHeat = emitter.heatPerSecond * integral(cooling, dt)
    for (let index = 0; index < this.grid.count; index++) {
      const coverage = this.grid.emitter[index]
      smoke[index] = smoke[index] * densityLoss + coverage * seedSmoke
      heat[index] = heat[index] * heatLoss + coverage * seedHeat
    }
  }

  /** Add versioned inlet target velocity and then apply buoyancy and D
   * fields on the same faces that participate in pressure projection. */
  applyForces(u: Float64Array, v: Float64Array, smoke: Float64Array, heat: Float64Array, dt: number): void {
    const { grid, input } = this
    const { emitter, thermalLift, smokeWeight } = input
    const { columns, rows } = grid
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const cell = row * columns + column, faceU = grid.uIndex(column, row)
        if (grid.openU[faceU]) {
          const coverage = (grid.emitter[cell] + grid.emitter[cell - 1]) / 2
          const weightedHeat = (heat[cell] + heat[cell - 1]) / 2
          const weightedSmoke = (smoke[cell] + smoke[cell - 1]) / 2
          const acceleration = this.baseForceU[faceU] + this.upU[faceU] * (thermalLift * weightedHeat - smokeWeight * weightedSmoke)
          u[faceU] += response(coverage, dt) * (emitter.velocityX - u[faceU]) + acceleration * dt
        }
        if (grid.openV[cell]) {
          const above = cell - columns
          const coverage = (grid.emitter[cell] + (grid.emitter[above] ?? 0)) / 2
          const weightedHeat = (heat[cell] + (heat[above] ?? 0)) / 2
          const weightedSmoke = (smoke[cell] + (smoke[above] ?? 0)) / 2
          const acceleration = this.baseForceV[cell] + this.upV[cell] * (thermalLift * weightedHeat - smokeWeight * weightedSmoke)
          v[cell] += response(coverage, dt) * (emitter.velocityY - v[cell]) + acceleration * dt
        }
      }
    }
  }

  /** Handbook p.32 e_up opposes effective gravity at the face. Wind adds
   * acceleration without redefining up. A zero gravity vector keeps authored
   * 2D convection meaningful with the composition's negative-Y up vector.
   * All of these fields are static for a bake and can be sampled once. */
  private prepareFace(x: number, y: number, axis: 'x' | 'y', face: number, force: Float64Array, up: Float64Array): void {
    const wx = this.grid.originX + x * this.grid.dx, wy = this.grid.originY + y * this.grid.dy
    let gx = this.gravityX, gy = this.gravityY, wind = 0
    for (const field of this.input.fields) {
      if (!environmentAccelerationContains2D(field, wx, wy)) continue
      if (field.kind === 'gravity') {
        gx += field.acceleration.x
        gy += field.acceleration.y
      } else wind += field.acceleration[axis]
    }
    const component = axis === 'x' ? gx : gy
    const magnitude = Math.hypot(gx, gy)
    force[face] = component + wind
    up[face] = magnitude > 0 ? -component / magnitude : axis === 'y' ? -1 : 0
  }
}

/** Integral of exp(-loss*t) from zero to step, including exact zero loss. */
function integral(loss: number, seconds: number): number {
  return loss === 0 ? seconds : -Math.expm1(-loss * seconds) / loss
}

/** The authored inlet velocity is a target with bounded exponential response. */
function response(coverage: number, seconds: number): number {
  return -Math.expm1(-coverage * seconds * INLET_RESPONSE_PER_SECOND)
}
