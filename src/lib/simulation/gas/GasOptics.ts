/** Beer–Lambert opacity for a uniform planar sample across a depth in metres.
 * The validated density is kg/m³ and extinction is m²/kg. Natural optical
 * depth is dimensionless. expm1 maintains accuracy for nearly clear cells. */
export function smokeOpticalAlpha(density: number, extinction: number, depthM: number): number {
  return -Math.expm1(-density * extinction * depthM)
}

/** Integrate uniform emission through the attenuating slab. The contribution
 * tends to emission × depth when extinction tends to zero. A bounded artistic
 * exposure maps that integrated contribution to display alpha. */
export function flameOpticalAlpha(emission: number, density: number, extinction: number, depthM: number, gain: number): number {
  const sigma = density * extinction
  const opticalDistance = sigma === 0 ? depthM : smokeOpticalAlpha(density, extinction, depthM) / sigma
  return -Math.expm1(-emission * gain * opticalDistance)
}
