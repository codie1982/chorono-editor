/** Converts a straight display-sRGB sample to linear light without quantizing. */
export function srgbToLinear(sample: number): number {
  return sample <= 0.04045 ? sample / 12.92 : ((sample + 0.055) / 1.055) ** 2.4
}

/** Converts straight linear light to display sRGB without clamping or quantizing. */
export function linearToSrgb(sample: number): number {
  return sample <= 0.0031308 ? 12.92 * sample : 1.055 * sample ** (1 / 2.4) - 0.055
}
