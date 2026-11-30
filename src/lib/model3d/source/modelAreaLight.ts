/** Rectangular emitter and finite editor coverage guide. Lengths are world
 * metres. Spread is the full angle across the guide, in degrees. */
export interface ModelAreaLightCoverage {
  width: number
  height: number
  spread: number
  range: number
}

export const DEFAULT_AREA_COVERAGE: Readonly<ModelAreaLightCoverage> = { width: 1, height: .65, spread: 50, range: 3 }
export const AREA_COVERAGE_LIMITS = {
  width: [.01, 1000], height: [.01, 1000], spread: [1, 160], range: [.01, 1000],
} as const satisfies Record<keyof ModelAreaLightCoverage, readonly [number, number]>

/** Reject missing and out-of-range coverage before the source reaches a
 * renderer. A finite upper spread keeps the guide clear of the 180° pole. */
export function assertAreaLightCoverage(coverage: ModelAreaLightCoverage | undefined): void {
  if (!coverage || (Object.keys(AREA_COVERAGE_LIMITS) as (keyof ModelAreaLightCoverage)[]).some(key => {
    const [min, max] = AREA_COVERAGE_LIMITS[key], value = coverage[key]
    return !Number.isFinite(value) || value < min || value > max
  })) throw new Error('Invalid Area Light coverage.')
}
