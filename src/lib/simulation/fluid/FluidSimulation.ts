import { ParticleEmissionAccumulator } from '@/lib/particles/runtime/ParticleEmissionAccumulator'
import { environmentAccelerationContains2D, type EnvironmentAcceleration2D } from '../SceneEnvironment2D'
import { SimulationClock } from '../SimulationClock'
import type { Xpbd2DCollider } from '../xpbd'
import { FluidBoundary, type FluidRectM } from './FluidBoundary'
import { FluidDensityConstraints } from './FluidDensityConstraints'
import { crossesFluidDrain, FluidEmission } from './FluidEmission'
import { latticeAreaM2 } from './FluidKernel'
import { MAX_FLUID_ITERATIONS, MAX_FLUID_PARTICLES, MAX_FLUID_TICKS } from './FluidLimits'
import { FluidRecording } from './FluidRecording'

/** Input space is fixed composition world metres with +X right and +Y down.
 * Rate is particles/s, acceleration m/s², density kg/m², and the clock is
 * relative to the Physics Scene start in milliseconds. */
export interface FluidSimulationInput {
  readonly stepHz: number
  readonly durationMs: number
  readonly sampleFps: number
  readonly bounds: FluidRectM
  readonly emitter: FluidRectM & { readonly rate: number; readonly initialCount: number; readonly seed: number }
  readonly drain?: FluidRectM
  readonly spacingM: number
  readonly restDensityKgM2: number
  readonly iterations: number
  readonly colliders: readonly Xpbd2DCollider[]
  readonly accelerationMps2: { readonly x: number; readonly y: number }
  readonly fields?: readonly EnvironmentAcceleration2D[]
  readonly maxParticles: number
}

/** Owned portable recording values. Frame offsets index ids and packed XY
 * pairs. Each frame's IDs are globally allocated, positive, sorted and never
 * recycled. Event arrays store all fixed ticks (1 birth / 2 drain), including
 * skipped render samples. massKg is the common mass of one particle. */
export interface FluidSimulationResult {
  readonly sampleTimesMs: Float64Array
  readonly frameOffsets: Uint32Array
  readonly ids: Uint32Array
  readonly positionsM: Float32Array
  readonly eventTicks: Uint32Array
  readonly eventIds: Uint32Array
  readonly eventKinds: Uint8Array
  readonly massKg: number
  /** Peak realized density/rest density across all completed fixed steps. */
  readonly maxDensityRatio: number
}

export const PBF_2D_SOLVER_VERSION = 'pbf-planar-poly6-v1'
const MAX_FLUID_FIELDS = 32
const MAX_POSITION_WORK = 16_000_000

/**
 * Deterministic single-phase planar PBF. Uses normalized 2D Poly6 with
 * H=2ℓ, equal calibrated particle masses and static density samples at
 * boundaries. Only compression is constrained at the free surface.
 * No checkpoint, source mutation, viscosity or surface mesh is produced.
 * A failed/cancelled solve never returns a partial recording.
 */
export function solveFluidSimulation(input: FluidSimulationInput, signal?: AbortSignal): FluidSimulationResult {
  verifyCancellation(signal)
  const clock = new SimulationClock(input)
  assertFluidInput(input, clock)
  const boundary = new FluidBoundary(input.bounds, input.spacingM, input.colliders)
  const state = new FluidState(input, boundary)
  const recorder = new FluidRecording(clock, input.maxParticles, input.emitter, input.durationMs)
  for (let site = 0; site < input.emitter.initialCount; site++) state.birth(site, 0, recorder)
  recorder.frame(0, state.ids, state.positions, state.count)
  let maxDensityRatio = state.density()
  const accumulator = new ParticleEmissionAccumulator()
  const dt = 1 / input.stepHz
  for (let tick = 1; tick <= clock.totalTicks; tick++) {
    verifyCancellation(signal)
    state.step(dt, tick, recorder)
    const births = accumulator.advance(input.emitter.rate, dt, input.maxParticles - state.count).count
    for (let birth = 0; birth < births; birth++) state.emit(tick, recorder)
    maxDensityRatio = Math.max(maxDensityRatio, state.density())
    if (clock.isSampleTick(tick)) recorder.frame(tick, state.ids, state.positions, state.count)
  }
  verifyCancellation(signal)
  return recorder.finish(latticeAreaM2(input.spacingM) * input.restDensityKgM2, maxDensityRatio)
}

/** Mutable transient arrays use compact live slots sorted by stable ID.
 * Slot compaction is stable, occurs after a full step and never changes IDs. */
class FluidState {
  readonly ids: Uint32Array
  readonly positions: Float64Array
  private readonly previous: Float64Array
  private readonly velocities: Float64Array
  private readonly constraints: FluidDensityConstraints
  private readonly emission: FluidEmission
  private readonly fields: readonly EnvironmentAcceleration2D[]
  private readonly baseX: number
  private readonly baseY: number
  private serial = 0
  count = 0

  constructor(private readonly input: FluidSimulationInput, private readonly boundary: FluidBoundary) {
    const capacity = input.maxParticles
    this.ids = new Uint32Array(capacity)
    this.positions = new Float64Array(capacity * 2)
    this.previous = new Float64Array(capacity * 2)
    this.velocities = new Float64Array(capacity * 2)
    this.constraints = new FluidDensityConstraints(input.spacingM, capacity, boundary)
    this.emission = new FluidEmission(input.emitter, input.spacingM, input.emitter.seed, boundary)
    if (this.emission.count < Math.max(input.emitter.initialCount, input.emitter.rate > 0 ? 1 : 0)) {
      throw new RangeError('Fluid emitter has too little free space for its initial particles at the chosen spacing.')
    }
    this.fields = input.fields ?? []
    const hasGravityOverride = this.fields.some(field => field.kind === 'gravity')
    this.baseX = hasGravityOverride ? 0 : input.accelerationMps2.x
    this.baseY = hasGravityOverride ? 0 : input.accelerationMps2.y
  }

  /** All scheduled births get exact fixed tick timestamps and zero initial velocity. */
  birth(site: number, tick: number, recorder: FluidRecording): void {
    const id = ++this.serial
    recorder.event(tick, id, 1)
    this.ids[this.count] = id
    const offset = this.count++ * 2
    this.positions[offset] = this.emission.x(site)
    this.positions[offset + 1] = this.emission.y(site)
    this.velocities[offset] = 0
    this.velocities[offset + 1] = 0
  }

  /** A late-tick birth can use space vacated by a drain at this tick. */
  emit(tick: number, recorder: FluidRecording): void {
    this.birth(this.emission.next(this.positions, this.count), tick, recorder)
  }

  density(): number { return this.constraints.measure(this.positions, this.count) }

  /** Semi-implicit prediction, Jacobi constraints, then swept drain removal
   * and velocity reconstruction. Births are appended after this operation. */
  step(dt: number, tick: number, recorder: FluidRecording): void {
    this.predict(dt)
    this.constraints.solve(this.positions, this.count, this.input.iterations)
    let next = 0
    const drain = this.input.drain
    for (let index = 0; index < this.count; index++) {
      const source = 2 * index
      const x = this.positions[source]
      const y = this.positions[source + 1]
      const oldX = this.previous[source]
      const oldY = this.previous[source + 1]
      if (drain && crossesFluidDrain(drain, oldX, oldY, x, y)) {
        recorder.event(tick, this.ids[index], 2)
        continue
      }
      this.ids[next] = this.ids[index]
      const target = next++ * 2
      this.positions[target] = x
      this.positions[target + 1] = y
      this.velocities[target] = (x - oldX) / dt
      this.velocities[target + 1] = (y - oldY) / dt
    }
    this.count = next
  }

  /** D's radial wind and gravity field semantics match Rope/Cloth. At the
   * first crossing continued relative motion slides along a static barrier. */
  private predict(dt: number): void {
    for (let offset = 0; offset < this.count * 2; offset += 2) {
      const x = this.positions[offset]
      const y = this.positions[offset + 1]
      this.previous[offset] = x
      this.previous[offset + 1] = y
      let ax = this.baseX
      let ay = this.baseY
      for (const field of this.fields) {
        if (!environmentAccelerationContains2D(field, x, y)) continue
        ax += field.acceleration.x
        ay += field.acceleration.y
      }
      const dx = (this.velocities[offset] + ax * dt) * dt
      const dy = (this.velocities[offset + 1] + ay * dt) * dt
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new RangeError('Fluid velocity became nonfinite.')
      const point = this.boundary.move(x, y, dx, dy)
      this.positions[offset] = point.x
      this.positions[offset + 1] = point.y
    }
  }
}

/** Admit ranges before allocating the scene/solver recording buffers. */
function assertFluidInput(input: FluidSimulationInput, clock: SimulationClock): void {
  const { spacingM, bounds, emitter, drain, iterations, maxParticles, restDensityKgM2 } = input
  if (clock.totalTicks > MAX_FLUID_TICKS || !Number.isInteger(maxParticles) || maxParticles < 1 || maxParticles > MAX_FLUID_PARTICLES
    || !Number.isInteger(iterations) || iterations < 1 || iterations > MAX_FLUID_ITERATIONS) throw new RangeError('Fluid fixed-step, iteration or particle capacity exceeded.')
  const fieldCount = input.fields?.length ?? 0
  if (fieldCount > MAX_FLUID_FIELDS || clock.totalTicks * maxParticles * (1 + iterations + fieldCount) > MAX_POSITION_WORK) {
    throw new RangeError('Fluid simulation exceeds its position work budget.')
  }
  const mass = latticeAreaM2(spacingM) * restDensityKgM2
  if (!validRect(bounds) || !validRect(emitter) || drain && !validRect(drain)
    || !(spacingM >= 1e-6) || !(restDensityKgM2 > 0) || !Number.isFinite(mass) || mass <= 0
    || Math.min(bounds.width, bounds.height) < spacingM
    || Math.max(Math.abs(bounds.x), Math.abs(bounds.y), Math.abs(bounds.x + bounds.width), Math.abs(bounds.y + bounds.height)) / spacingM > 2 ** 16
    || ![bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height].every(value => Number.isFinite(Math.fround(value)))) {
    throw new RangeError('Invalid fluid bounds, emitter, drain, spacing or rest density.')
  }
  if (!Number.isInteger(emitter.initialCount) || emitter.initialCount < 0 || emitter.initialCount > maxParticles
    || !Number.isSafeInteger(emitter.seed) || !Number.isFinite(emitter.rate) || emitter.rate < 0) throw new RangeError('Invalid fluid emitter rate, seed or initial count.')
  if (![input.accelerationMps2.x, input.accelerationMps2.y].every(Number.isFinite) || input.fields?.some(field =>
    ![field.acceleration.x, field.acceleration.y, field.originMeters.x, field.originMeters.y].every(Number.isFinite)
    || (field.radiusMeters !== undefined && (!Number.isFinite(field.radiusMeters) || field.radiusMeters < 0)))) {
    throw new RangeError('Invalid fluid acceleration fields.')
  }
}

/** Finite, positive rectangle with observable extent in world metres. */
function validRect(rect: FluidRectM): boolean {
  const right = rect.x + rect.width, bottom = rect.y + rect.height
  return [rect.x, rect.y, right, bottom].every(Number.isFinite) && right > rect.x && bottom > rect.y
}

function verifyCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Fluid simulation cancelled.')
}
