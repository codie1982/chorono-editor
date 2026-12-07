import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import { clampUnit, IMAGE_ALPHA_EPSILON, linearToSrgb, srgbToLinear } from './color'

/** Presentation order for the V2 blend operators. Each ID is a persisted value. */
export const IMAGE_BLEND_FAMILIES = {
  Normal: ['normal', 'dissolve'],
  Darken: ['darken', 'multiply', 'colorBurn', 'linearBurn', 'darkerColor'],
  Lighten: ['lighten', 'screen', 'colorDodge', 'linearDodge', 'lighterColor'],
  Contrast: ['overlay', 'softLight', 'hardLight', 'vividLight', 'linearLight', 'pinLight', 'hardMix'],
  Comparison: ['difference', 'exclusion', 'subtract', 'divide'],
  Components: ['hue', 'saturation', 'color', 'luminosity'],
} as const

export const IMAGE_BLEND_MODES = [
  ...IMAGE_BLEND_FAMILIES.Normal, ...IMAGE_BLEND_FAMILIES.Darken, ...IMAGE_BLEND_FAMILIES.Lighten,
  ...IMAGE_BLEND_FAMILIES.Contrast, ...IMAGE_BLEND_FAMILIES.Comparison, ...IMAGE_BLEND_FAMILIES.Components,
] as const

export type ImageBlendMode = typeof IMAGE_BLEND_MODES[number]
export type ImageBlendSpace = 'display-srgb-v1' | 'linear-srgb-v1'

/** UI names are separate from persisted IDs. */
export const IMAGE_BLEND_LABELS: Readonly<Record<ImageBlendMode, string>> = {
  normal: 'Normal', dissolve: 'Dissolve', darken: 'Darken', multiply: 'Multiply',
  colorBurn: 'Color Burn', linearBurn: 'Linear Burn', darkerColor: 'Darker Color',
  lighten: 'Lighten', screen: 'Screen', colorDodge: 'Color Dodge', linearDodge: 'Linear Dodge (Add)',
  lighterColor: 'Lighter Color', overlay: 'Overlay', softLight: 'Soft Light', hardLight: 'Hard Light',
  vividLight: 'Vivid Light', linearLight: 'Linear Light', pinLight: 'Pin Light', hardMix: 'Hard Mix',
  difference: 'Difference', exclusion: 'Exclusion', subtract: 'Subtract', divide: 'Divide',
  hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity',
}

type RGB = readonly [number, number, number]
type VectorMode = 'darkerColor' | 'lighterColor' | 'hue' | 'saturation' | 'color' | 'luminosity'

/** W3C protects the fully white backdrop before the zero-source test. */
function colorBurn(b: number, s: number): number {
  return b === 1 ? 1 : s === 0 ? 0 : 1 - Math.min(1, (1 - b) / s)
}

/** W3C protects the fully black backdrop before the white-source test. */
function colorDodge(b: number, s: number): number {
  return b === 0 ? 0 : s === 1 ? 1 : Math.min(1, b / (1 - s))
}

/** Select the Chorono Burn or Dodge branch across the source midpoint. */
function vividLight(b: number, s: number): number {
  return s <= 0.5 ? colorBurn(b, 2 * s) : colorDodge(b, 2 * s - 1)
}

/** Separable V2 blend formulas. Inputs for the SDR blend function are bounded
 * straight channels. Normal and Dissolve preserve the straight source. */
function blendChannel(b: number, s: number, mode: Exclude<ImageBlendMode, VectorMode>): number {
  switch (mode) {
    case 'normal': case 'dissolve': return s
    case 'darken': return Math.min(b, s)
    case 'multiply': return b * s
    case 'colorBurn': return colorBurn(b, s)
    case 'linearBurn': return clampUnit(b + s - 1)
    case 'lighten': return Math.max(b, s)
    case 'screen': return 1 - (1 - b) * (1 - s)
    case 'colorDodge': return colorDodge(b, s)
    case 'linearDodge': return clampUnit(b + s)
    case 'overlay': return b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)
    case 'hardLight': return s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)
    case 'softLight': {
      if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b)
      const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)
      return b + (2 * s - 1) * (d - b)
    }
    case 'vividLight': return vividLight(b, s)
    case 'linearLight': return clampUnit(b + 2 * s - 1)
    case 'pinLight': return s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)
    case 'hardMix': return vividLight(b, s) >= 0.5 ? 1 : 0
    case 'difference': return Math.abs(b - s)
    case 'exclusion': return b + s - 2 * b * s
    case 'subtract': return clampUnit(b - s)
    case 'divide': return s <= IMAGE_ALPHA_EPSILON ? (b <= IMAGE_ALPHA_EPSILON ? 0 : 1) : clampUnit(b / s)
  }
}

/** Whether the blend must evaluate the whole color together. */
function isVectorMode(mode: ImageBlendMode): mode is VectorMode {
  return mode === 'darkerColor' || mode === 'lighterColor' || mode === 'hue'
    || mode === 'saturation' || mode === 'color' || mode === 'luminosity'
}

/** W3C weighted luminosity in the blending space. */
function lum([r, g, b]: RGB): number {
  return 0.3 * r + 0.59 * g + 0.11 * b
}

/** Linear-light Rec.709 luminance for the Darker/Lighter whole-color modes. */
function luminance([r, g, b]: RGB): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** W3C saturation, independent of HSL adjustments. */
function saturation(color: RGB): number {
  return Math.max(...color) - Math.min(...color)
}

/** Map each channel relative to the min/max. This yields the W3C sorted-channel
 * result, including equal min/max channels, without mutating the input. */
function setSaturation([r, g, b]: RGB, target: number): RGB {
  const min = Math.min(r, g, b), range = Math.max(r, g, b) - min
  if (range === 0) return [0, 0, 0]
  return [(r - min) * target / range, (g - min) * target / range, (b - min) * target / range]
}

/** Shift luminosity and contract the RGB interval around it when outside gamut. */
function setLuminosity(color: RGB, target: number): RGB {
  const delta = target - lum(color)
  const r = color[0] + delta, g = color[1] + delta, b = color[2] + delta
  const min = Math.min(r, g, b), max = Math.max(r, g, b)
  const scale = min < 0 ? target / (target - min) : max > 1 ? (1 - target) / (max - target) : 1
  return [target + (r - target) * scale, target + (g - target) * scale, target + (b - target) * scale]
}

/** Evaluate the W3C component blends and the Chorono whole-color comparisons.
 * In equal-luma comparisons the backdrop wins. */
function blendVector(b: RGB, s: RGB, mode: VectorMode, space: ImageBlendSpace): RGB {
  const measure = space === 'linear-srgb-v1' ? luminance : lum
  switch (mode) {
    case 'darkerColor': return measure(b) <= measure(s) ? b : s
    case 'lighterColor': return measure(b) >= measure(s) ? b : s
    case 'hue': return setLuminosity(setSaturation(s, saturation(b)), lum(b))
    case 'saturation': return setLuminosity(setSaturation(b, saturation(s)), lum(b))
    case 'color': return setLuminosity(s, lum(b))
    case 'luminosity': return setLuminosity(b, lum(s))
  }
}

/** Evaluate B(b,s) in straight color at a fixed SDR operator boundary. Normal
 * preserves headroom and Dissolve quantizes effective alpha separately. */
export function blendImageColors(b: RGB, s: RGB, mode: ImageBlendMode, space: ImageBlendSpace): RGB {
  if (mode === 'normal' || mode === 'dissolve') return s
  const lower: RGB = [clampUnit(b[0]), clampUnit(b[1]), clampUnit(b[2])]
  const upper: RGB = [clampUnit(s[0]), clampUnit(s[1]), clampUnit(s[2])]
  if (isVectorMode(mode)) return blendVector(lower, upper, mode, space)
  return [blendChannel(lower[0], upper[0], mode), blendChannel(lower[1], upper[1], mode), blendChannel(lower[2], upper[2], mode)]
}

/** Prepare a stable per-cel Dissolve sampler. Coordinates are integer document
 * pixels. The uint32 normalization returns [0, 1), independent of traversal. */
export function createDissolveSampler(seed: number, layerId: string, frameId: string): (x: number, y: number) => number {
  const cell = JSON.stringify([layerId, frameId])
  const word = Number.parseInt(hashCanonicalRecords('texture-dissolve-v1', [cell]).slice(0, 8), 16)
  return (x, y) => {
    let bits = seed ^ Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca77) ^ Math.imul(word + 1, 0xc2b2ae3d)
    bits = Math.imul(bits ^ bits >>> 16, 0x7feb352d)
    bits = Math.imul(bits ^ bits >>> 15, 0x846ca68b)
    return ((bits ^ bits >>> 16) >>> 0) / 0x1_0000_0000
  }
}

/** Convenience query for one document pixel. Use the prepared sampler in loops. */
export function dissolveThreshold(x: number, y: number, seed: number, layerId: string, frameId: string): number {
  return createDissolveSampler(seed, layerId, frameId)(x, y)
}

/** Read straight linear or display RGB from a premultiplied pixel. */
function straightChannel(channel: number, alpha: number, display: boolean): number {
  if (alpha <= IMAGE_ALPHA_EPSILON) return 0
  return display ? linearToSrgb(channel / alpha) : channel / alpha
}

/** Read a straight triplet for whole-color blend operators only. */
function straightRgb(data: Float32Array, offset: number, alpha: number, display: boolean): RGB {
  return [straightChannel(data[offset], alpha, display), straightChannel(data[offset + 1], alpha, display),
    straightChannel(data[offset + 2], alpha, display)]
}

/** Source-over one pixel in the requested blend space, with V2 overlap mixing.
 * Inputs and mutated target store canonical linear premultiplied RGBA. Coverage
 * is layer fill × mask × layer opacity; caller supplies a seed sample for Dissolve. */
export function compositeImagePixel(
  target: Float32Array, ti: number, source: Float32Array, si: number, mode: ImageBlendMode,
  space: ImageBlendSpace, coverage: number, dissolveValue?: number,
): void {
  const sourceAlpha = source[si + 3], backdropAlpha = target[ti + 3]
  let alpha = sourceAlpha * coverage
  if (alpha === 0) return
  if (mode === 'dissolve' && alpha < 1) {
    if (dissolveValue === undefined) throw new Error('Dissolve requires a document-coordinate sample')
    if (dissolveValue >= alpha) return
    alpha = 1
  }
  const outAlpha = alpha + backdropAlpha * (1 - alpha)
  if (backdropAlpha === 0 || (mode === 'normal' || mode === 'dissolve') && space === 'linear-srgb-v1') {
    const factor = sourceAlpha > IMAGE_ALPHA_EPSILON ? alpha / sourceAlpha : 0
    for (let channel = 0; channel < 3; channel++) {
      target[ti + channel] = source[si + channel] * factor + target[ti + channel] * (1 - alpha)
    }
  } else {
    const display = space === 'display-srgb-v1'
    const blended = isVectorMode(mode) ? blendImageColors(straightRgb(target, ti, backdropAlpha, display),
      straightRgb(source, si, sourceAlpha, display), mode, space) : undefined
    for (let channel = 0; channel < 3; channel++) {
      const b = straightChannel(target[ti + channel], backdropAlpha, display)
      const s = straightChannel(source[si + channel], sourceAlpha, display)
      const mix = blended?.[channel] ?? (mode === 'normal' || mode === 'dissolve'
        ? s : blendChannel(clampUnit(b), clampUnit(s), mode as Exclude<ImageBlendMode, VectorMode>))
      const adjusted = s + (mix - s) * backdropAlpha
      const premul = alpha * adjusted + backdropAlpha * (1 - alpha) * b
      target[ti + channel] = display && outAlpha > IMAGE_ALPHA_EPSILON
        ? srgbToLinear(premul / outAlpha) * outAlpha : premul
    }
  }
  target[ti + 3] = outAlpha
}
