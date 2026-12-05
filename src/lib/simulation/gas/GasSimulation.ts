import type { EnvironmentAcceleration2D } from '../SceneEnvironment2D'
import { SimulationClock } from '../SimulationClock'
import type { Xpbd2DCollider } from '../xpbd'
import { assertGasCombustion, GasCombustion, type GasCombustionSettings } from './GasCombustion'
import { GasGrid, type GasRectM } from './GasGrid'
import { MAX_GAS_BYTES, MAX_GAS_GRID_CELLS, MAX_GAS_SUBSTEPS, MAX_GAS_TICKS } from './GasLimits'
import { GasPressureProjection } from './GasPressureProjection'
import { GasSources } from './GasSources'
import { GasTransport } from './GasTransport'

/** World X-right/Y-down metres and seconds. Centered smoke is kg/m³, source
 * rates kg/m³/s and K/s, inlet velocity m/s and field accelerations m/s². */
export interface GasSimulationInput {
  readonly stepHz: number
  readonly durationMs: number
  readonly sampleFps: number
  readonly domain: GasRectM
  readonly columns: number
  readonly rows: number
  readonly emitter: GasRectM & { readonly smokePerSecond: number; readonly heatPerSecond: number;
    readonly velocityX: number; readonly velocityY: number }
  readonly ambientK: number
  readonly thermalLift: number
  readonly smokeWeight: number
  readonly smokeDecay: number
  readonly cooling: number
  readonly openTop: boolean
  readonly gravity: { readonly x: number; readonly y: number }
  readonly fields: readonly EnvironmentAcceleration2D[]
  readonly colliders: readonly Xpbd2DCollider[]
  readonly combustion?: GasCombustionSettings
}

export interface GasSimulationDiagnostics {
  /** Peak pre/post-project RMS divergence, independently measured, s⁻¹. */
  readonly divergenceBefore: number
  readonly divergenceAfter: number
  readonly relativePressureResidual: number
  readonly maxCfl: number
  readonly maxSubsteps: number
  readonly injectedSmokeKgPerMeter: number
  readonly clippedEmitterFraction: number
  readonly burnedFuelKgPerMeter?: number
  readonly reactionSmokeKgPerMeter?: number
}

/** Complete detached output. Scalars are sample-major, row-major. Smoke is
 * nonnegative and temperature absolute Kelvin, including ambient solids. */
export interface GasSimulationResult {
  readonly sampleTimesMs: Float64Array
  readonly smoke: Float32Array
  readonly temperature: Float32Array
  readonly fuel?: Float32Array
  readonly emission?: Float32Array
  readonly diagnostics: GasSimulationDiagnostics
}

type GasFlameChannels = Readonly<{ fuel: Float32Array; emission: Float32Array }>

const ADVECT_CFL = .9
const MAX_GAS_WORK = 160_000_000
const MAX_ENVIRONMENT_ITEMS = 64

/**
 * Deterministic bounded 2D MAC smoke solver, handbook v1.1 pp.31–33.
 * First-order semi-Lagrangian field transport with RK2 trajectories is
 * monotone and numerically diffusive. It does not guarantee scalar-mass
 * conservation during advection. Report gross source mass per unit depth.
 * An optional visual reaction uses the same clock, transport and pressure.
 * Playback is independent of checkpoint, collider animation and appearance.
 */
export function solveGasSimulation(input: GasSimulationInput, signal?: AbortSignal): GasSimulationResult {
  checkCancelled(signal)
  const clock = new SimulationClock(input)
  assertInput(input, clock)
  const grid = new GasGrid(input)
  const simulation = new GasState(input, grid)
  const entries = grid.count * clock.sampleCount
  const smoke = new Float32Array(entries)
  const temperature = new Float32Array(entries)
  const flame = input.combustion ? { fuel: new Float32Array(entries), emission: new Float32Array(entries) } : undefined
  simulation.record(smoke, temperature, 0, flame)
  const dt = 1 / input.stepHz
  for (let tick = 1; tick <= clock.totalTicks; tick++) {
    simulation.step(dt, signal)
    if (clock.isSampleTick(tick)) simulation.record(smoke, temperature, clock.sampleIndexForTick(tick), flame)
  }
  checkCancelled(signal)
  return { sampleTimesMs: clock.sampleTimesMs(), smoke, temperature, ...flame,
    diagnostics: simulation.diagnostics(clock.durationMs / 1000) }
}

/** Own reusable staggered and centered double-buffered runtime arrays. */
class GasState {
  private u: Float64Array
  private v: Float64Array
  private nextU: Float64Array
  private nextV: Float64Array
  private scalars: Float64Array[]
  private nextScalars: Float64Array[]
  private readonly transport: GasTransport
  private readonly sources: GasSources
  private readonly combustion?: GasCombustion
  private readonly pressure: GasPressureProjection
  private readonly inletCourantRate: number
  private work = 0
  private divergenceBefore = 0
  private divergenceAfter = 0
  private relativePressureResidual = 0
  private maxCfl = 0
  private maxSubsteps = 0

  constructor(private readonly input: GasSimulationInput, private readonly grid: GasGrid) {
    this.u = new Float64Array(grid.openU.length)
    this.v = new Float64Array(grid.openV.length)
    this.nextU = new Float64Array(this.u.length)
    this.nextV = new Float64Array(this.v.length)
    this.scalars = [new Float64Array(grid.count), new Float64Array(grid.count)]
    this.nextScalars = [new Float64Array(grid.count), new Float64Array(grid.count)]
    if (input.combustion) {
      this.scalars.push(new Float64Array(grid.count))
      this.nextScalars.push(new Float64Array(grid.count))
      this.combustion = new GasCombustion(input.combustion, grid, input.ambientK)
    }
    this.transport = new GasTransport(grid)
    this.sources = new GasSources(input, grid)
    this.pressure = new GasPressureProjection(grid)
    this.inletCourantRate = grid.emitterArea <= 0 ? 0
      : Math.abs(input.emitter.velocityX) / grid.dx + Math.abs(input.emitter.velocityY) / grid.dy
  }

  /** Integrate exactly one outer tick, allocating up to eight CFL-limited
   * substeps. New pressure state can reduce the remaining step size. */
  step(seconds: number, signal?: AbortSignal): void {
    let remaining = seconds, used = 0
    while (remaining > 1e-12 * seconds) {
      checkCancelled(signal)
      const rate = Math.max(this.inletCourantRate, this.velocityCourantRate())
      const needed = Math.max(1, Math.ceil(rate * remaining / ADVECT_CFL))
      if (used + needed > MAX_GAS_SUBSTEPS) throw new RangeError('Gas CFL exceeds its substep budget. Reduce velocity or use a smaller solver step.')
      const dt = remaining / needed
      this.maxCfl = Math.max(this.maxCfl, dt * rate)
      this.advance(dt)
      remaining -= dt
      used++
    }
    this.maxSubsteps = Math.max(this.maxSubsteps, used)
  }

  /** Place one complete regular sample in the pre-admitted output arrays. */
  record(smoke: Float32Array, temperature: Float32Array, sample: number, flame?: GasFlameChannels): void {
    const offset = sample * this.grid.count
    for (let i = 0; i < this.grid.count; i++) {
      smoke[offset + i] = this.scalars[0][i]
      temperature[offset + i] = this.input.ambientK + this.scalars[1][i]
      if (!Number.isFinite(smoke[offset + i]) || !Number.isFinite(temperature[offset + i])) {
        throw new RangeError('Gas fields exceed portable precision.')
      }
    }
    if (flame && this.combustion) {
      flame.fuel.set(this.scalars[2], offset)
      flame.emission.set(this.combustion.emission, offset)
    }
  }

  /** Preserve source mass and chosen substep/pressure evidence for inspection. */
  diagnostics(seconds: number): GasSimulationDiagnostics {
    return { divergenceBefore: this.divergenceBefore, divergenceAfter: this.divergenceAfter,
      relativePressureResidual: this.relativePressureResidual, maxCfl: this.maxCfl, maxSubsteps: this.maxSubsteps,
      injectedSmokeKgPerMeter: this.input.emitter.smokePerSecond * this.grid.emitterArea * seconds,
      clippedEmitterFraction: this.grid.clippedEmitterFraction, ...this.combustion?.diagnostics() }
  }

  /** Transport old scalars/velocities, add sources, force and project in
   * the common order. Temperature offset and smoke remain nonnegative. */
  private advance(dt: number): void {
    this.charge(this.grid.count * (this.combustion ? 14 : 12))
    this.transport.velocity(this.u, this.v, this.nextU, this.nextV, dt)
    this.transport.scalars(this.scalars, this.nextScalars, this.u, this.v, dt)
    const u = this.u, v = this.v, scalars = this.scalars
    this.u = this.nextU
    this.v = this.nextV
    this.scalars = this.nextScalars
    this.nextU = u
    this.nextV = v
    this.nextScalars = scalars
    const [smoke, heat] = this.scalars
    this.sources.injectAndDecay(smoke, heat, dt)
    this.combustion?.react(this.scalars[2], smoke, heat, dt)
    this.sources.applyForces(this.u, this.v, smoke, heat, dt)
    const report = this.pressure.project(this.u, this.v, this.charge)
    this.divergenceBefore = Math.max(this.divergenceBefore, report.divergenceBefore)
    this.divergenceAfter = Math.max(this.divergenceAfter, report.divergenceAfter)
    this.relativePressureResidual = Math.max(this.relativePressureResidual, report.relativePressureResidual)
  }

  /** Component maxima give a conservative rectangular-cell L1 CFL bound. */
  private velocityCourantRate(): number {
    let u = 0, v = 0
    for (let i = 0; i < this.u.length; i++) u = Math.max(u, Math.abs(this.u[i]))
    for (let i = 0; i < this.v.length; i++) v = Math.max(v, Math.abs(this.v[i]))
    return u / this.grid.dx + v / this.grid.dy
  }

  private readonly charge = (work: number): void => {
    this.work += work
    if (this.work > MAX_GAS_WORK) throw new RangeError('Gas simulation exceeds its fixed-step work budget.')
  }
}

/** Validate media and all finite quantities before creating dense arrays. */
function assertInput(input: GasSimulationInput, clock: SimulationClock): void {
  const { columns, rows, ambientK, thermalLift, smokeWeight, smokeDecay, cooling, domain, emitter, gravity } = input
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1
    || columns * rows > MAX_GAS_GRID_CELLS || clock.totalTicks > MAX_GAS_TICKS) throw new RangeError('Gas grid or fixed-step capacity exceeded.')
  const cells = columns * rows
  if (input.combustion !== undefined) assertGasCombustion(input.combustion)
  const scalarBytes = input.combustion ? 16 : 8
  if (4096 + 12 + clock.sampleCount * (8 + cells * scalarBytes) > MAX_GAS_BYTES) throw new RangeError('Gas playback exceeds its media byte budget.')
  const dx = domain.width / columns, dy = domain.height / rows
  const maximumDiagonal = 2 / (dx * dx) + 3 / (dy * dy)
  if (!validRect(domain) || !validRect(emitter) || !(maximumDiagonal > 0) || !Number.isFinite(maximumDiagonal)
    || ![ambientK, thermalLift, smokeWeight, smokeDecay, cooling, emitter.smokePerSecond, emitter.heatPerSecond]
      .every(value => Number.isFinite(value) && value >= 0) || ambientK <= 0 || !Number.isFinite(Math.fround(ambientK))
    || ![gravity.x, gravity.y, emitter.velocityX, emitter.velocityY].every(Number.isFinite)) {
    throw new RangeError('Invalid Gas geometry, force, or scalar settings.')
  }
  if (input.fields.length > MAX_ENVIRONMENT_ITEMS || input.colliders.length > MAX_ENVIRONMENT_ITEMS
    || input.fields.some(field => ![field.originMeters.x, field.originMeters.y, field.acceleration.x, field.acceleration.y].every(Number.isFinite)
      || (field.radiusMeters !== undefined && (!Number.isFinite(field.radiusMeters) || field.radiusMeters < 0)))) {
    throw new RangeError('Gas environment exceeds its supported static profile.')
  }
}

/** Strictly positive finite physical area and representable edges. */
function validRect(rect: GasRectM): boolean {
  const right = rect.x + rect.width, bottom = rect.y + rect.height
  const area = rect.width * rect.height
  return [rect.x, rect.y, right, bottom, area].every(Number.isFinite) && area > 0 && right > rect.x && bottom > rect.y
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Gas simulation cancelled.')
}
