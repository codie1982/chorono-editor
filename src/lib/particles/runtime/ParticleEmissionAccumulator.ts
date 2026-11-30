/**
 * A compact, owned birth schedule for one interval. Birth offsets are
 * `firstOffsetSeconds + index * intervalSeconds` for 0 <= index < count.
 * No particle arrays or solver state are allocated. IDs are birth serials;
 * system instance and reset generation must be supplied by the runtime owner.
 */
export interface ParticleBirthSchedule {
  readonly count: number
  readonly firstBirthSerial: number
  readonly firstOffsetSeconds: number
  readonly intervalSeconds: number
  readonly remainder: number
}

/**
 * Per-emitter fractional rate integration for the new stateful profile only.
 * Implements handbook v1.1 p.27: A += R*h; B=floor(A); A-=B. A compensated
 * cumulative integral avoids repeated subtraction and common fixed-step drift.
 * Inputs are particle/s and seconds, with a constant rate inside each interval.
 * No UI clock/PRNG/pool ownership is added; the caller uses SimulationClock.
 * Overflow uses the explicit stop policy: errors leave all state unchanged.
 * A new generation owns a new accumulator; legacy ceil-at-time-zero emission
 * and numeric IDs are never routed through this class.
 */
export class ParticleEmissionAccumulator {
  private integral = 0
  private compensation = 0
  private birthSerial = 0

  /** Fractional scheduled particle count, dimensionless and in [0,1). */
  get remainder(): number { return this.integral - this.birthSerial }

  /**
   * Schedule one nonnegative interval, or throw RangeError on invalid input,
   * capacity overflow or loss of safe integer serials. Zero duration/rate are
   * valid and produce no births. The caller must commit this schedule exactly
   * once with its successful tick; failed ticks discard/rebuild the runtime.
   */
  advance(ratePerSecond: number, durationSeconds: number, availableCapacity: number): ParticleBirthSchedule {
    if (!Number.isFinite(ratePerSecond) || ratePerSecond < 0
      || !Number.isFinite(durationSeconds) || durationSeconds < 0
      || !Number.isSafeInteger(availableCapacity) || availableCapacity < 0) {
      throw new RangeError('Particle emission requires finite nonnegative rate/time and safe integer capacity')
    }
    const increment = ratePerSecond * durationSeconds
    if (!Number.isFinite(increment)) throw new RangeError('Particle emission integral overflow')
    const corrected = increment - this.compensation
    const integral = this.integral + corrected
    const serial = Math.floor(integral)
    if (!Number.isSafeInteger(serial) || serial >= Number.MAX_SAFE_INTEGER) throw new RangeError('Particle birth serial exhausted')
    const count = serial - this.birthSerial
    if (count < 0) throw new RangeError('Particle emission lost numerical monotonicity')
    if (count > availableCapacity) throw new RangeError(`Particle emission capacity exceeded: requested ${count}, available ${availableCapacity}`)
    const result: ParticleBirthSchedule = {
      count, firstBirthSerial: this.birthSerial + 1,
      firstOffsetSeconds: count ? (1 - this.remainder) / ratePerSecond : 0,
      intervalSeconds: count ? 1 / ratePerSecond : 0,
      remainder: integral - serial,
    }
    this.compensation = (integral - this.integral) - corrected
    this.integral = integral
    this.birthSerial = serial
    return result
  }
}
