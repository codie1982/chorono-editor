/**
 * Normalized 2D Poly6 SPH kernel and its exact gradient for equal-mass PBF.
 * W = 4(1-r²/H²)³/(πH²) and ∇W = -24(1-r²/H²)²(x_i-x_j)/(πH⁴).
 * The polar-area integral 8/H² ∫₀ᴴ r(1-r²/H²)³ dr equals one.
 * Units are W m⁻² and ∇W m⁻³. Outside support both are exactly zero.
 */
export class FluidKernel {
  private readonly inverseSupportSquared: number
  private readonly weightScale: number
  private readonly gradientScale: number

  constructor(readonly supportM: number) {
    this.inverseSupportSquared = 1 / (supportM * supportM)
    this.weightScale = 4 / Math.PI * this.inverseSupportSquared
    this.gradientScale = -6 * this.weightScale * this.inverseSupportSquared
  }

  /** Weight at a finite nonnegative squared separation in m². */
  weight(distanceSquared: number): number {
    const factor = Math.max(0, 1 - distanceSquared * this.inverseSupportSquared)
    return this.weightScale * factor * factor * factor
  }

  /** Multiply by the separation vector in metres to get the exact gradient. */
  gradientFactor(distanceSquared: number): number {
    const factor = Math.max(0, 1 - distanceSquared * this.inverseSupportSquared)
    return factor > 0 ? this.gradientScale * factor * factor : 0
  }
}

/** At H=2ℓ, a fully populated square lattice has exactly density ρ0 with
 * m/ρ0=16πℓ²/51. This fixes the rest-density error at startup for uniform fill. */
export function latticeAreaM2(spacingM: number): number {
  return 16 * Math.PI / 51 * spacingM * spacingM
}
