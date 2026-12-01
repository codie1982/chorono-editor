import { describe, expect, it } from 'vitest'
import { blendImageColors, compositeImagePixel, createDissolveSampler, IMAGE_BLEND_MODES, type ImageBlendMode } from './blend'
import { floatToRgba8, linearToSrgb, rgba8ToFloat, srgbToLinear } from './color'
import { applyImageEffect, assertImageEffect, createImageEffect, editImageChannelParams, imageEffectHalo,
  imageMotionSamples, IMAGE_EFFECTS, type ImageEffectOperator } from './effects'
import { imageLevelsAuto, imageLevelsDropper, imageLevelsHistogram, imageLevelsSample } from './levelsAnalysis'
import { boxBlur, gaussianBlur, gaussianWeights, motionBlur, readImageSample } from './sampling'

const linear = 'linear-srgb-v1', display = 'display-srgb-v1'

/** Fixture straight gray and alpha converted to the evaluator's linear premul layout. */
function gray(rgb: number, alpha: number): Float32Array {
  return Float32Array.of(rgb * alpha, rgb * alpha, rgb * alpha, alpha)
}

describe('V2 normalized color model and blending', () => {
  it('converts display sRGB without quantizing in either direction', () => {
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214041140482, 11)
    expect(linearToSrgb(0.25)).toBeCloseTo(0.537098730483, 11)
    const input = Uint8ClampedArray.of(255, 0, 11, 0, 128, 64, 32, 77)
    expect(Array.from(floatToRgba8(rgba8ToFloat(input)))).toEqual([0, 0, 0, 0, 128, 64, 32, 77])
  })

  it('implements all catalog entries and the V2 SDR separable formulas', () => {
    expect(new Set(IMAGE_BLEND_MODES).size).toBe(27)
    const expected: Partial<Record<ImageBlendMode, number>> = {
      normal: 0.8, dissolve: 0.8, darken: 0.4, multiply: 0.32, colorBurn: 0.25, linearBurn: 0.2,
      darkerColor: 0.4, lighten: 0.8, screen: 0.88, colorDodge: 1, linearDodge: 1, lighterColor: 0.8,
      overlay: 0.64, softLight: 0.5394733192, hardLight: 0.76, vividLight: 1, linearLight: 1, pinLight: 0.6,
      hardMix: 1, difference: 0.4, exclusion: 0.56, subtract: 0, divide: 0.5,
    }
    for (const mode of IMAGE_BLEND_MODES) {
      const value = expected[mode]
      if (value !== undefined) expect(blendImageColors([0.4, 0.4, 0.4], [0.8, 0.8, 0.8], mode, display)[0]).toBeCloseTo(value, 9)
    }
    expect(blendImageColors([1, 0.5, 0], [0, 0, 0], 'colorBurn', display)).toEqual([1, 0, 0])
    expect(blendImageColors([0, 0.5, 1], [1, 1, 1], 'colorDodge', display)).toEqual([0, 1, 1])
    expect(blendImageColors([0, 0.5, 1], [0, 1e-7, 1], 'divide', display)).toEqual([0, 1, 1])
    expect(blendImageColors([0.1, 0.1, 0.1], [0.8, 0.8, 0.8], 'softLight', display)[0]).toBeCloseTo(0.2176, 8)
  })

  it('uses whole-color and W3C component behavior rather than channelwise HSL', () => {
    const b = [0.8, 0.2, 0.1] as const, s = [0.1, 0.5, 0.9] as const
    expect(blendImageColors(b, s, 'darkerColor', display)).toEqual(b)
    expect(blendImageColors(b, s, 'lighterColor', display)).toEqual(s)
    const expected = {
      hue: [0.0855, 0.4355, 0.7855], saturation: [0.8615714286, 0.1758571429, 0.0615714286],
      color: [0.045, 0.445, 0.845], luminosity: [0.855, 0.255, 0.155],
    } as const
    for (const mode of ['hue', 'saturation', 'color', 'luminosity'] as const) {
      blendImageColors(b, s, mode, display).forEach((value, index) => expect(value).toBeCloseTo(expected[mode][index], 9))
    }
    expect(blendImageColors([0.04, 0.04, 0.04], [1, 0, 0], 'color', display)[0]).toBeCloseTo(0.1333333333, 9)
  })

  it('mixes B by backdrop alpha and applies source coverage once', () => {
    const source = gray(0.8, 1), opaque = gray(0.4, 1), partial = gray(0.4, 0.5), clear = gray(0, 0)
    compositeImagePixel(opaque, 0, source, 0, 'multiply', linear, 0.25)
    compositeImagePixel(partial, 0, source, 0, 'multiply', linear, 0.25)
    compositeImagePixel(clear, 0, source, 0, 'multiply', linear, 0.25)
    expect(opaque[0]).toBeCloseTo(0.38, 7)
    expect(partial[0]).toBeCloseTo(0.29, 7)
    expect(partial[3]).toBeCloseTo(0.625, 7)
    expect(partial[0] / partial[3]).toBeCloseTo(0.464, 7)
    expect(clear[0] / clear[3]).toBeCloseTo(0.8, 7)
    const original = partial.slice()
    compositeImagePixel(partial, 0, source, 0, 'overlay', linear, 0)
    expect(partial).toEqual(original)
  })

  it('distinguishes Porter–Duff display and linear blend spaces', () => {
    const source = gray(1, 0.5), linearTarget = gray(0, 1), displayTarget = gray(0, 1)
    compositeImagePixel(linearTarget, 0, source, 0, 'normal', linear, 1)
    compositeImagePixel(displayTarget, 0, source, 0, 'normal', display, 1)
    expect(floatToRgba8(linearTarget)[0]).toBe(188)
    expect(floatToRgba8(displayTarget)[0]).toBe(128)
  })

  it('uses a stable integer-coordinate Dissolve sample and a strict alpha cutoff', () => {
    const sampler = createDissolveSampler(7, 'L', 'F')
    const samples = [sampler(0, 0), sampler(1, 0), sampler(0, 1), sampler(1, 1)]
    expect(samples.map(value => value * 2 ** 32)).toEqual([0xcde47391, 0x1ea84865, 0x1710ecc8, 0xa0889bb6])
    const source = gray(0.8, 0.5), pixel = gray(0, 0)
    for (const sample of samples) {
      pixel.fill(0)
      compositeImagePixel(pixel, 0, source, 0, 'dissolve', display, 1, sample)
      expect(pixel[3]).toBe(Number(sample < 0.5))
    }
    expect(createDissolveSampler(7, 'L', 'F')(1, 1)).toBe(samples[3])
    expect(createDissolveSampler(7, 'L', 'next')(1, 1)).not.toBe(samples[3])
  })
})

describe('V2 filter registry and numeric reference kernels', () => {
  it('validates neutral defaults and returns the original buffer for no-ops', () => {
    const input = gray(1.5, 0.25)
    for (const name of Object.keys(IMAGE_EFFECTS) as ImageEffectOperator[]) {
      const effect = createImageEffect(name, 'test')
      expect(() => assertImageEffect(effect)).not.toThrow()
      expect(applyImageEffect(input, 1, 1, effect)).toBe(input)
      expect(imageEffectHalo(effect)).toEqual({ x: 0, y: 0 })
    }
    const effect = createImageEffect('levels', 'test')
    effect.params.inBlack = 1
    expect(() => assertImageEffect(effect)).toThrow('white must exceed')
    expect(() => assertImageEffect({ ...effect, operator: 'constructor' })).toThrow('Invalid image effect')
  })

  it('preserves alpha, neutral gamma, exposure headroom and HSL hue wrap', () => {
    const exposure = createImageEffect('exposure', 'e'), gain = createImageEffect('gainOffsetGamma', 'g')
    exposure.params.ev = 2
    const expanded = applyImageEffect(gray(0.625, 1), 1, 1, exposure)
    expect(expanded[0]).toBe(2.5)
    exposure.params.ev = -2
    expect(applyImageEffect(expanded, 1, 1, exposure)[0]).toBe(0.625)
    gain.params.gamma = 2
    expect(applyImageEffect(gray(0.25, 0.25), 1, 1, gain)[0]).toBeCloseTo(0.125, 7)
    const hsl = createImageEffect('hsl', 'h')
    hsl.params.hue = 120
    expect(Array.from(applyImageEffect(Float32Array.of(0.5, 0, 0, 0.5), 1, 1, hsl))).toEqual([0, 0.5, 0, 0.5])
    hsl.params.hue = -120
    expect(Array.from(applyImageEffect(Float32Array.of(0.5, 0, 0, 0.5), 1, 1, hsl))).toEqual([0, 0, 0.5, 0.5])
  })

  it('applies Levels in display space and retains untouched channels', () => {
    const levels = createImageEffect('levels', 'l')
    Object.assign(levels.params, { channel: 1, inBlack: 0.1, inWhite: 0.9, gamma: 2 })
    const input = gray(srgbToLinear(0.5), 0.5), output = applyImageEffect(input, 1, 1, levels)
    expect(linearToSrgb(output[0] / output[3])).toBeCloseTo(0.7071068, 7)
    expect(output[1]).toBe(input[1])
    expect(output[2]).toBe(input[2])
    expect(output[3]).toBe(input[3])
  })

  it('applies a master correction before independent RGB corrections', () => {
    const gain = createImageEffect('gainOffsetGamma', 'g')
    const configured = editImageChannelParams(editImageChannelParams(gain, 0, { gain: 2 }), 1, { offset: 0.25, gamma: 2 })
    expect(() => assertImageEffect(configured)).not.toThrow()
    const input = gray(0.25, 0.5), output = applyImageEffect(input, 1, 1, configured)
    expect(output[0] / output[3]).toBeCloseTo(Math.sqrt(0.75), 7)
    expect(output[1] / output[3]).toBe(0.5)
    expect(output[2] / output[3]).toBe(0.5)
    for (const [effect, key, max] of [[gain, 'gain', 8], [createImageEffect('exposure', 'e'), 'ev', 8],
      [createImageEffect('boxBlur', 'b'), 'iterations', 4]] as const) {
      expect(() => assertImageEffect({ ...effect, params: { ...effect.params, [key]: max } })).not.toThrow()
      expect(() => assertImageEffect({ ...effect, params: { ...effect.params, [key]: max + 1 } })).toThrow('Invalid parameters')
    }
  })

  it('uses all 256 alpha-weighted Levels bins and samples the selected input channel', () => {
    const pixels = Uint8ClampedArray.of(1, 2, 3, 0, 50, 51, 52, 128, 200, 201, 202, 255)
    const bins = imageLevelsHistogram(pixels, 1)
    expect(bins.length).toBe(256)
    expect(bins[1]).toBe(0)
    expect(bins[50]).toBe(128 / 255)
    expect(bins[200]).toBe(1)
    expect(imageLevelsAuto(bins)).toEqual({ inBlack: 50 / 255, inWhite: 200 / 255 })
    expect(imageLevelsAuto(imageLevelsHistogram(pixels.subarray(1 * 4, 2 * 4), 0))).toEqual({ inBlack: 50 / 255, inWhite: 52 / 255 })
    expect(imageLevelsAuto(imageLevelsHistogram(pixels.subarray(1 * 4, 2 * 4), 1))).toBeUndefined()
    expect(imageLevelsSample(pixels, 3, 0, 0, 1)).toBeUndefined()
    expect(imageLevelsSample(pixels, 3, 1.9, 0.5, 0)).toBe(51 / 255)
    expect(imageLevelsDropper('gray', 0.25, { inBlack: 0, inWhite: 1 })).toEqual({ gamma: 2 })
    expect(imageLevelsDropper('black', 0.75, { inBlack: 0, inWhite: 0.75 })).toBeUndefined()
  })

  it('preserves the Texture endpoint motion profile and the B02 midpoint reference', () => {
    const effect = createImageEffect('motionBlur', 'm')
    expect(imageMotionSamples({ length: 0 })).toBe(2)
    expect(imageMotionSamples({ length: 4.2 })).toBe(6)
    expect(imageMotionSamples({ length: 512 })).toBe(513)
    Object.assign(effect.params, { length: 4, samples: 4 })
    expect(() => assertImageEffect(effect)).not.toThrow()
    expect(() => assertImageEffect({ ...effect, params: { ...effect.params, samples: 514 } })).toThrow('Invalid parameters')
    const impulse = Float32Array.of(0, 0, 0, 1, 0, 0, 0)
    const endpointCenter = motionBlur(impulse, 7, 1, 1, 4, 0, imageMotionSamples(effect.params), 'transparent')[3]
    const midpointCenter = [1.5, 2.5, 3.5, 4.5]
      .reduce((sum, x) => sum + readImageSample(impulse, 7, 1, 1, x, 0, 0, 'transparent'), 0) / 4
    expect(endpointCenter).toBeCloseTo(1 / 6, 7)
    expect(midpointCenter).toBe(1 / 4)
    expect(imageEffectHalo(effect)).toEqual({ x: 3, y: 1 })
  })

  it('samples transparent, clamp, repeated-edge mirror and wrap at texel centers', () => {
    const input = Float32Array.of(0.1, 0.2, 0.8)
    const read = (x: number, boundary: 'transparent' | 'clamp' | 'mirror' | 'repeat') =>
      readImageSample(input, 3, 1, 1, x, 0, 0, boundary)
    expect(read(-1, 'transparent')).toBe(0)
    expect(read(-2, 'clamp')).toBeCloseTo(0.1, 7)
    expect(read(-2, 'mirror')).toBeCloseTo(0.2, 7)
    expect(read(-1, 'repeat')).toBeCloseTo(0.8, 7)
    expect(read(-0.5, 'repeat')).toBeCloseTo(0.45, 7)
  })

  it('normalizes impulse energy and keeps blur color proportional to alpha', () => {
    const input = new Float32Array(49)
    input[24] = 1
    const weights = gaussianWeights(1)
    expect(weights.length).toBe(7)
    expect(Array.from(weights)).toEqual(Array.from(weights).reverse())
    expect(weights.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 14)
    const sum = (surface: Float32Array) => surface.reduce((total, value) => total + value, 0)
    expect(sum(gaussianBlur(input, 7, 7, 1, 1, 'transparent'))).toBeCloseTo(1, 7)
    expect(sum(boxBlur(input, 7, 7, 1, 1, 2, 'transparent'))).toBeCloseTo(1, 7)
    const motion = motionBlur(input, 7, 7, 1, 2, 90, 3, 'transparent')
    expect(motion[17]).toBeCloseTo(1 / 3, 7)
    expect(motion[23]).toBe(0)
    expect(motion[31]).toBeCloseTo(1 / 3, 7)
    const edge = rgba8ToFloat(Uint8ClampedArray.of(255, 0, 0, 0, 0, 0, 255, 255))
    const blur = gaussianBlur(edge, 2, 1, 4, 1, 'repeat')
    expect(blur[0]).toBe(0)
    expect(blur[2]).toBe(blur[3])
    expect(floatToRgba8(blur)[2]).toBe(255)
  })

  it('releases allocated filter intermediates and result on cancellation', () => {
    const input = new Float32Array(16), live = new Set<Float32Array>()
    let checkpoints = 0
    expect(() => gaussianBlur(input, 2, 2, 4, 1, 'clamp', {
      allocate: size => { const output = new Float32Array(size); live.add(output); return output },
      release: buffer => { live.delete(buffer) },
      check: () => { if (++checkpoints === 3) throw new Error('stale') },
    })).toThrow('stale')
    expect(live.size).toBe(0)
  })
})
