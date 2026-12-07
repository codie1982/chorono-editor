import type { GasGrid } from './GasGrid'

/** Visual reaction parameters. Fuel rate is mass fraction/s, ignition is
 * absolute K, burn rate s⁻¹, heatReleaseK is Q/cp in K per burned fraction,
 * and smokeYield is kg of smoke per kg of burned fuel. */
export interface GasCombustionSettings {
  readonly fuelPerSecond: number
  readonly ignitionK: number
  readonly burnRate: number
  readonly heatReleaseK: number
  readonly smokeYield: number
}

/** Fixed ambient carrier density for the first planar visual profile. */
export const GAS_AIR_DENSITY_KG_M3 = 1.2

/**
 * Handbook v1.1 pp.32–33. Source fuel is clamped to the admitted mass
 * fraction [0,1]. At/above ignition, b = Yf(1−exp(−k dt)) under the explicit
 * assumption of unlimited ambient oxygen. Consume b, add Q/cp·b to the
 * temperature offset, and add yield·ρair·b to smoke density. The separate
 * instantaneous burn monitor b/dt measures the latest completed substep.
 * Only local reacting cells emit. No physical optical calibration or
 * delayed radiative heat feedback is applied (handbook p.38).
 */
export class GasCombustion {
  readonly emission: Float64Array
  private readonly airMassKgPerMeter: number
  private burnedFuelKgPerMeter = 0

  constructor(private readonly settings: GasCombustionSettings,
    private readonly grid: GasGrid, private readonly ambientK: number) {
    this.emission = new Float64Array(grid.count)
    this.airMassKgPerMeter = GAS_AIR_DENSITY_KG_M3 * grid.dx * grid.dy
  }

  /** Inject and react after transport/decay and before forces. Borrow
   * these mutable centered buffers from the same MAC solver substep. */
  react(fuel: Float64Array, smoke: Float64Array, heat: Float64Array, dt: number): void {
    const { fuelPerSecond, burnRate, ignitionK, heatReleaseK, smokeYield } = this.settings
    const injection = fuelPerSecond * dt
    const burnFraction = -Math.expm1(-burnRate * dt)
    const smokePerBurn = smokeYield * GAS_AIR_DENSITY_KG_M3
    let burned = 0
    for (let i = 0; i < this.grid.count; i++) {
      if (!this.grid.fluid[i]) {
        fuel[i] = 0
        this.emission[i] = 0
        continue
      }
      const available = Math.min(1, fuel[i] + injection * this.grid.emitter[i])
      const consumed = available > 0 && this.ambientK + heat[i] >= ignitionK ? available * burnFraction : 0
      fuel[i] = available - consumed
      this.emission[i] = consumed / dt
      smoke[i] += smokePerBurn * consumed
      heat[i] += heatReleaseK * consumed
      burned += consumed
    }
    this.burnedFuelKgPerMeter += burned * this.airMassKgPerMeter
  }

  /** Gross reaction mass per metre of scene depth, before later decay or
   * advection. Base source smoke is owned by the gas diagnostics. */
  diagnostics(): { readonly burnedFuelKgPerMeter: number; readonly reactionSmokeKgPerMeter: number } {
    const burnedFuelKgPerMeter = this.burnedFuelKgPerMeter
    const reactionSmokeKgPerMeter = burnedFuelKgPerMeter * this.settings.smokeYield
    if (!Number.isFinite(burnedFuelKgPerMeter) || !Number.isFinite(reactionSmokeKgPerMeter)) {
      throw new RangeError('Gas reaction mass exceeds portable precision.')
    }
    return { burnedFuelKgPerMeter, reactionSmokeKgPerMeter }
  }
}

/** Reject invalid reactions before allocating any dense channel. */
export function assertGasCombustion(settings: GasCombustionSettings): void {
  if (!settings || ![settings.fuelPerSecond, settings.burnRate, settings.heatReleaseK, settings.smokeYield]
    .every(value => Number.isFinite(value) && value >= 0) || !Number.isFinite(settings.ignitionK) || settings.ignitionK <= 0
    || !Number.isFinite(settings.smokeYield * GAS_AIR_DENSITY_KG_M3)) {
    throw new RangeError('Invalid Gas combustion settings.')
  }
}
