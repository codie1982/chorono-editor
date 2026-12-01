import { linearToSrgb, srgbToLinear } from '../../../color/srgb'

export { linearToSrgb, srgbToLinear }

/** Straight color becomes unstable near zero alpha, independent of RGB range. */
export const IMAGE_ALPHA_EPSILON = 1e-6

/** Clip an SDR component or a unitless coverage into its declared domain. */
export function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value))
}

const byteToLinear = Float64Array.from({ length: 256 }, (_, index) => srgbToLinear(index / 255))

/** Read straight sRGB RGBA8 into a caller-owned, linear premultiplied buffer.
 * Overwrites only the supplied output and keeps zero-alpha RGB zero. */
export function rgba8ToFloat(input: Uint8ClampedArray, output: Float32Array = new Float32Array(input.length)): Float32Array {
  for (let offset = 0; offset < input.length; offset += 4) {
    const alpha = input[offset + 3] / 255
    output[offset] = byteToLinear[input[offset]] * alpha
    output[offset + 1] = byteToLinear[input[offset + 1]] * alpha
    output[offset + 2] = byteToLinear[input[offset + 2]] * alpha
    output[offset + 3] = alpha
  }
  return output
}

/** Present linear premultiplied pixels as straight SDR RGBA8. Quantization
 * occurs here; the input and its color headroom remain available to callers. */
export function floatToRgba8(input: Float32Array, output: Uint8ClampedArray = new Uint8ClampedArray(input.length)): Uint8ClampedArray {
  for (let offset = 0; offset < input.length; offset += 4) {
    const alpha = clampUnit(input[offset + 3])
    const alphaByte = Math.round(255 * alpha)
    for (let channel = 0; channel < 3; channel++) {
      output[offset + channel] = alphaByte && alpha > IMAGE_ALPHA_EPSILON
        ? Math.round(255 * linearToSrgb(clampUnit(input[offset + channel] / alpha)))
        : 0
    }
    output[offset + 3] = alphaByte
  }
  return output
}
