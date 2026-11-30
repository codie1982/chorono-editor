import type { MaterialPatternSample, NoiseTextureSample } from './evaluateMaterialTextureGraph'
import { encodeMaterialChannel } from './materialColor'

export const MATERIAL_PATTERN_SIZE = 256

/** Hash lattice coordinates, seed and octave with fixed unsigned 32-bit mixing.
 * Unlike the sequential particle RNG, a pixel is reproducible in any evaluation order. */
function latticeValue(x: number, y: number, seed: number, octave: number): number {
  let bits = seed ^ Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77) ^ Math.imul(octave + 1, 0xc2b2ae3d)
  bits = Math.imul(bits ^ bits >>> 16, 0x7feb352d)
  bits = Math.imul(bits ^ bits >>> 15, 0x846ca68b)
  return ((bits ^ bits >>> 16) >>> 0) / 0xffffffff
}

/** Interpolate periodic value-noise lattices on [0, 1]. Each successive octave
 * doubles the grid density and halves its weight. The normalized sum stays in [0, 1]. */
function noiseValue(u: number, v: number, { scale, seed, octaves }: NoiseTextureSample): number {
  let sum = 0, totalWeight = 0, weight = 1, period = scale
  for (let octave = 0; octave < octaves; octave++) {
    const uu = u * period, vv = v * period
    const iu = Math.floor(uu), iv = Math.floor(vv)
    const fu = uu - iu, fv = vv - iv
    const a = fu * fu * (3 - 2 * fu), b = fv * fv * (3 - 2 * fv)
    const x = iu % period, y = iv % period
    const nextX = (x + 1) % period, nextY = (y + 1) % period
    const top = latticeValue(x, y, seed, octave) * (1 - a) + latticeValue(nextX, y, seed, octave) * a
    const bottom = latticeValue(x, nextY, seed, octave) * (1 - a) + latticeValue(nextX, nextY, seed, octave) * a
    sum += (top * (1 - b) + bottom * b) * weight
    totalWeight += weight
    period *= 2
    weight *= .5
  }
  return sum / totalWeight
}

/** Fill a caller-owned RGBA8 buffer from validated settings, sampling texel
 * centers over one tile in glTF image order. UV transforms belong to the sampler.
 * Checker colors and color Noise are sRGB bytes. Noise coverage is linear gray. */
export function rasterizeMaterialPattern(sample: MaterialPatternSample, pixels: Uint8ClampedArray, width: number, height: number): void {
  const colorA = sample.pattern === 'checker' ? Number.parseInt(sample.colorA.slice(1), 16) : 0
  const colorB = sample.pattern === 'checker' ? Number.parseInt(sample.colorB.slice(1), 16) : 0
  for (let y = 0; y < height; y++) {
    const v = (y + .5) / height
    for (let x = 0; x < width; x++) {
      const u = (x + .5) / width, offset = (y * width + x) * 4
      if (sample.pattern === 'checker') {
        const tile = Math.floor(u * sample.tilesU) + Math.floor(v * sample.tilesV)
        const color = tile % 2 === 0 ? colorA : colorB
        pixels[offset] = color >>> 16
        pixels[offset + 1] = (color >>> 8) & 255
        pixels[offset + 2] = color & 255
      } else {
        const value = noiseValue(u, v, sample)
        const gray = sample.scalar ? Math.round(value * 255) : encodeMaterialChannel(value)
        pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = gray
      }
      pixels[offset + 3] = 255
    }
  }
}
