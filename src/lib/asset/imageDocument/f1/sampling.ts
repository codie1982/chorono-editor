/** Boundary policy is part of each filter's source, independent of viewport repeat. */
export const IMAGE_BOUNDARIES = ['transparent', 'clamp', 'mirror', 'repeat'] as const
export type ImageBoundary = typeof IMAGE_BOUNDARIES[number]

/** A synchronous filter borrows a checkpoint and a scratch allocator from its host.
 * A result transfers to the caller; the kernel returns intermediates on every exit. */
export interface ImageKernelOptions {
  check?: () => void
  allocate?: (length: number) => Float32Array
  release?: (buffer: Float32Array) => void
}

/** Run a pass into a newly allocated buffer of the requested element count. */
export function writeImageKernelBuffer(
  length: number, options: ImageKernelOptions, write: (output: Float32Array) => void,
): Float32Array {
  const output = options.allocate?.(length) ?? new Float32Array(length)
  try {
    write(output)
    return output
  } catch (error) {
    options.release?.(output)
    throw error
  }
}

/** Resolve an integer-centered pixel index. Mirror reflects with repeated edge
 * texels, for example -1 → 0 and width → width - 1. Transparent resolves to -1. */
function boundaryIndex(index: number, length: number, boundary: ImageBoundary): number {
  if (index >= 0 && index < length) return index
  if (boundary === 'transparent') return -1
  if (boundary === 'clamp') return index < 0 ? 0 : length - 1
  const period = boundary === 'repeat' ? length : 2 * length
  const wrapped = ((index % period) + period) % period
  return wrapped < length ? wrapped : period - 1 - wrapped
}

/** Read one channel at a resolved index; no allocation or state change. */
function sampleAt(data: Float32Array, width: number, channels: number, x: number, y: number, channel: number): number {
  return x < 0 || y < 0 ? 0 : data[(y * width + x) * channels + channel]
}

/** Sample one interleaved channel with bilinear weights. A coordinate of zero
 * denotes the first pixel center. Convert a document edge coordinate by -0.5. */
export function readImageSample(
  data: Float32Array, width: number, height: number, channels: number,
  x: number, y: number, channel: number, boundary: ImageBoundary,
): number {
  const i = Math.floor(x), j = Math.floor(y), tx = x - i, ty = y - j
  const x0 = boundaryIndex(i, width, boundary), y0 = boundaryIndex(j, height, boundary)
  const a = sampleAt(data, width, channels, x0, y0, channel)
  if (tx === 0 && ty === 0) return a
  const x1 = boundaryIndex(i + 1, width, boundary), y1 = boundaryIndex(j + 1, height, boundary)
  const b = sampleAt(data, width, channels, x1, y0, channel)
  const c = sampleAt(data, width, channels, x0, y1, channel)
  const d = sampleAt(data, width, channels, x1, y1, channel)
  const top = a + (b - a) * tx, bottom = c + (d - c) * tx
  return top + (bottom - top) * ty
}

/** Generate a normalized, symmetric 1D Gaussian sampled at integer offsets.
 * Sigma is in document pixels. Sigma zero has support at the center only. */
export function gaussianWeights(sigma: number): Float64Array {
  if (sigma === 0) return Float64Array.of(1)
  const radius = Math.ceil(3 * sigma), weights = new Float64Array(2 * radius + 1)
  let total = 0
  for (let index = -radius; index <= radius; index++) {
    const weight = Math.exp(-0.5 * (index / sigma) ** 2)
    weights[index + radius] = weight
    total += weight
  }
  for (let index = 0; index < weights.length; index++) weights[index] /= total
  return weights
}

/** Set separable pass strides for an interleaved row-major surface. */
function imagePassStrides(width: number, height: number, channels: number, horizontal: boolean) {
  return horizontal
    ? { length: width, lines: height, stride: channels, lineStride: width * channels }
    : { length: height, lines: width, stride: width * channels, lineStride: channels }
}

/** Convolve scanlines with fixed weights. The boundary policy applies separately
 * on each axis and contributes zero outside the domain for transparency. */
function convolveAxis(
  input: Float32Array, width: number, height: number, channels: number, horizontal: boolean,
  weights: Float64Array, boundary: ImageBoundary, options: ImageKernelOptions,
): Float32Array {
  const { length, lines, stride, lineStride } = imagePassStrides(width, height, channels, horizontal)
  const radius = (weights.length - 1) / 2
  const indexes = new Int32Array(length + 2 * radius)
  for (let index = 0; index < indexes.length; index++) indexes[index] = boundaryIndex(index - radius, length, boundary)
  return writeImageKernelBuffer(input.length, options, output => {
    for (let line = 0; line < lines; line++) {
      options.check?.()
      const start = line * lineStride
      for (let pos = 0; pos < length; pos++) {
        for (let channel = 0; channel < channels; channel++) {
          let sum = 0
          const base = start + channel
          for (let tap = 0; tap < weights.length; tap++) {
            const index = indexes[pos + tap]
            if (index >= 0) sum += weights[tap] * input[base + index * stride]
          }
          output[base + pos * stride] = sum
        }
      }
    }
  })
}

/** Apply an isotropic Gaussian to linear premultiplied RGBA or scalar coverage.
 * Uses ±ceil(3σ) along each axis. Sigma zero returns the borrowed input. */
export function gaussianBlur(
  input: Float32Array, width: number, height: number, channels: number, sigma: number,
  boundary: ImageBoundary, options: ImageKernelOptions = {},
): Float32Array {
  if (sigma === 0) return input
  const weights = gaussianWeights(sigma)
  const horizontal = convolveAxis(input, width, height, channels, true, weights, boundary, options)
  try {
    return convolveAxis(horizontal, width, height, channels, false, weights, boundary, options)
  } finally {
    options.release?.(horizontal)
  }
}

/** Compute one normalized box pass by subtracting the leaving sample and adding
 * the entering sample, conserving the full kernel denominator at boundaries. */
function boxAxis(
  input: Float32Array, width: number, height: number, channels: number, horizontal: boolean,
  radius: number, boundary: ImageBoundary, options: ImageKernelOptions,
): Float32Array {
  const { length, lines, stride, lineStride } = imagePassStrides(width, height, channels, horizontal)
  const taps = 2 * radius + 1
  const indexes = new Int32Array(length + taps - 1)
  for (let index = 0; index < indexes.length; index++) indexes[index] = boundaryIndex(index - radius, length, boundary)
  return writeImageKernelBuffer(input.length, options, output => {
    for (let line = 0; line < lines; line++) {
      options.check?.()
      for (let channel = 0; channel < channels; channel++) {
        const base = line * lineStride + channel
        let sum = 0
        for (let tap = 0; tap < taps; tap++) {
          const index = indexes[tap]
          if (index >= 0) sum += input[base + index * stride]
        }
        for (let pos = 0; pos < length; pos++) {
          output[base + pos * stride] = sum / taps
          if (pos + 1 === length) break
          const leaving = indexes[pos], entering = indexes[pos + taps]
          if (leaving >= 0) sum -= input[base + leaving * stride]
          if (entering >= 0) sum += input[base + entering * stride]
        }
      }
    }
  })
}

/** Apply the normalized square box kernel `iterations` times. A radius of zero
 * returns the borrowed source. Positive radius results are caller-owned. */
export function boxBlur(
  input: Float32Array, width: number, height: number, channels: number, radius: number,
  iterations: number, boundary: ImageBoundary, options: ImageKernelOptions = {},
): Float32Array {
  if (radius === 0) return input
  let current = input
  try {
    for (let pass = 0; pass < iterations; pass++) {
      const horizontal = boxAxis(current, width, height, channels, true, radius, boundary, options)
      const previous = current
      try {
        current = boxAxis(horizontal, width, height, channels, false, radius, boundary, options)
      } finally {
        options.release?.(horizontal)
      }
      if (previous !== input) options.release?.(previous)
    }
    return current
  } catch (error) {
    if (current !== input) options.release?.(current)
    throw error
  }
}

/** Average equally spaced bilinear samples on a centered line. Direction is
 * clockwise from +X in the document's Y-down pixels. Zero length is identity. */
export function motionBlur(
  input: Float32Array, width: number, height: number, channels: number, length: number,
  angleDegrees: number, samples: number, boundary: ImageBoundary, options: ImageKernelOptions = {},
): Float32Array {
  if (length === 0) return input
  const radians = angleDegrees * Math.PI / 180
  const directionX = Math.cos(radians), directionY = Math.sin(radians)
  const dx = Math.abs(directionX) < 1e-12 ? 0 : directionX * length
  const dy = Math.abs(directionY) < 1e-12 ? 0 : directionY * length
  const offsets = Array.from({ length: samples }, (_, index) => {
    const t = index / (samples - 1) - 0.5
    return { x: t * dx, y: t * dy }
  })
  return writeImageKernelBuffer(input.length, options, output => {
    for (let y = 0; y < height; y++) {
      options.check?.()
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * channels
        for (let channel = 0; channel < channels; channel++) {
          let total = 0
          for (const point of offsets) {
            total += readImageSample(input, width, height, channels, x + point.x, y + point.y, channel, boundary)
          }
          output[offset + channel] = total / samples
        }
      }
    }
  })
}
