import { clampUnit, IMAGE_ALPHA_EPSILON, linearToSrgb, srgbToLinear } from './color'
import {
  boxBlur, gaussianBlur, IMAGE_BOUNDARIES, motionBlur, writeImageKernelBuffer,
  type ImageBoundary, type ImageKernelOptions,
} from './sampling'

interface ImageEffectField {
  label: string
  min: number
  max: number
  step: number
  default: number
  unit?: string
  options?: readonly string[]
  integer?: boolean
}

interface ImageEffectDefinition {
  label: string
  family: 'color' | 'blur'
  space: 'linear-srgb-v1' | 'display-srgb-v1'
  fields: Readonly<Record<string, ImageEffectField>>
  boundary?: ImageBoundary
}

const channel = { label: 'Channel', min: 0, max: 3, step: 1, default: 0, integer: true, options: ['RGB', 'Red', 'Green', 'Blue'] }
const gamma = { label: 'Gamma', min: 0.1, max: 10, step: 0.01, default: 1 }

/** Version 1 CPU profiles and their UI fields. Pixel lengths are in document
 * coordinates, gamma is a positive exponent denominator and degree angles are Y-down. */
export const IMAGE_EFFECTS = {
  gainOffsetGamma: {
    label: 'Gain / Offset / Gamma', family: 'color', space: 'linear-srgb-v1', fields: {
      channel, gain: { label: 'Gain', min: 0, max: 16, step: 0.01, default: 1 },
      offset: { label: 'Offset', min: -1, max: 1, step: 0.01, default: 0 }, gamma,
    },
  },
  exposure: {
    label: 'Exposure', family: 'color', space: 'linear-srgb-v1', fields: {
      ev: { label: 'Exposure', min: -10, max: 10, step: 0.01, default: 0, unit: 'EV' },
    },
  },
  hsl: {
    label: 'Hue / Saturation / Lightness', family: 'color', space: 'display-srgb-v1', fields: {
      hue: { label: 'Hue', min: -180, max: 180, step: 1, default: 0, unit: '°' },
      saturation: { label: 'Saturation', min: -1, max: 1, step: 0.01, default: 0 },
      lightness: { label: 'HSL lightness', min: -1, max: 1, step: 0.01, default: 0 },
    },
  },
  levels: {
    label: 'Levels', family: 'color', space: 'display-srgb-v1', fields: {
      channel, inBlack: { label: 'Input black', min: 0, max: 1, step: 0.001, default: 0 },
      inWhite: { label: 'Input white', min: 0, max: 1, step: 0.001, default: 1 }, gamma,
      outBlack: { label: 'Output black', min: 0, max: 1, step: 0.001, default: 0 },
      outWhite: { label: 'Output white', min: 0, max: 1, step: 0.001, default: 1 },
    },
  },
  gaussianBlur: {
    label: 'Gaussian Blur', family: 'blur', space: 'linear-srgb-v1', boundary: 'clamp', fields: {
      sigma: { label: 'Sigma', min: 0, max: 128, step: 0.1, default: 0, unit: 'px' },
    },
  },
  boxBlur: {
    label: 'Box Blur', family: 'blur', space: 'linear-srgb-v1', boundary: 'clamp', fields: {
      radius: { label: 'Radius', min: 0, max: 128, step: 1, default: 0, unit: 'px', integer: true },
      iterations: { label: 'Iterations', min: 1, max: 8, step: 1, default: 1, integer: true },
    },
  },
  motionBlur: {
    label: 'Motion Blur', family: 'blur', space: 'linear-srgb-v1', boundary: 'clamp', fields: {
      length: { label: 'Distance', min: 0, max: 512, step: 1, default: 0, unit: 'px' },
      angle: { label: 'Angle', min: -180, max: 180, step: 1, default: 0, unit: '°' },
      samples: { label: 'Samples', min: 2, max: 128, step: 1, default: 9, integer: true },
    },
  },
} as const satisfies Record<string, ImageEffectDefinition>

export type ImageEffectOperator = keyof typeof IMAGE_EFFECTS

/** Serializable effect instance. The owning layer records evaluation order. */
export interface ImageEffect {
  id: string
  operator: ImageEffectOperator
  version: 1
  enabled: boolean
  amount: number
  params: Record<string, number>
  boundary?: ImageBoundary
}

/** Read the uniform registry view when an instance is selected dynamically. */
export function imageEffectDefinition(operator: ImageEffectOperator): ImageEffectDefinition {
  return IMAGE_EFFECTS[operator]
}

/** Create a neutral effect with its stable authoring ID and independent parameters. */
export function createImageEffect(operator: ImageEffectOperator, id: string): ImageEffect {
  const definition = imageEffectDefinition(operator)
  const params = Object.fromEntries(Object.entries(definition.fields).map(([key, field]) => [key, field.default]))
  return { id, operator, version: 1, enabled: true, amount: 1, params, ...(definition.boundary && { boundary: definition.boundary }) }
}

/** Guard untrusted portable data without coercion. An invalid edit is rejected
 * before committing the surrounding layer recipe or evaluating a pixel. */
export function assertImageEffect(value: unknown): asserts value is ImageEffect {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid image effect')
  const effect = value as Record<string, unknown>
  if (typeof effect.id !== 'string' || effect.id.length === 0 || effect.id.length > 128
    || typeof effect.operator !== 'string' || !Object.hasOwn(IMAGE_EFFECTS, effect.operator)
    || effect.version !== 1 || typeof effect.enabled !== 'boolean'
    || typeof effect.amount !== 'number' || !Number.isFinite(effect.amount) || effect.amount < 0 || effect.amount > 1
    || !effect.params || typeof effect.params !== 'object' || Array.isArray(effect.params)) {
    throw new Error('Invalid image effect')
  }
  const definition = imageEffectDefinition(effect.operator as ImageEffectOperator)
  const keys = Object.keys(effect.params), fields = Object.entries(definition.fields)
  const params = effect.params as Record<string, unknown>
  if (keys.length !== fields.length || fields.some(([key, field]) => {
    const param = params[key]
    return !Object.hasOwn(params, key) || typeof param !== 'number' || !Number.isFinite(param)
      || param < field.min || param > field.max || (field.integer && !Number.isInteger(param))
  })) throw new Error(`Invalid parameters for ${definition.label}`)
  if (effect.boundary !== undefined && (!definition.boundary || !IMAGE_BOUNDARIES.includes(effect.boundary as ImageBoundary))) {
    throw new Error(`Invalid boundary for ${definition.label}`)
  }
  if (effect.operator === 'levels' && Number(params.inWhite) <= Number(params.inBlack)) {
    throw new Error('Levels input white must exceed input black')
  }
}

/** Identify exact no-ops before allocation or color-space conversion. */
function identity(effect: ImageEffect): boolean {
  if (!effect.enabled || effect.amount === 0) return true
  const p = effect.params
  switch (effect.operator) {
    case 'gainOffsetGamma': return p.gain === 1 && p.offset === 0 && p.gamma === 1
    case 'exposure': return p.ev === 0
    case 'hsl': return p.hue === 0 && p.saturation === 0 && p.lightness === 0
    case 'levels': return p.inBlack === 0 && p.inWhite === 1 && p.gamma === 1 && p.outBlack === 0 && p.outWhite === 1
    case 'gaussianBlur': return p.sigma === 0
    case 'boxBlur': return p.radius === 0
    case 'motionBlur': return p.length === 0
  }
}

/** Conservatively describe source support in document pixels for ROI planning.
 * Transparent, clamped or mirrored patch boundaries must be true image boundaries. */
export function imageEffectHalo(effect: ImageEffect): { x: number; y: number } {
  if (identity(effect)) return { x: 0, y: 0 }
  const p = effect.params
  switch (effect.operator) {
    case 'gaussianBlur': {
      const radius = Math.ceil(3 * p.sigma)
      return { x: radius, y: radius }
    }
    case 'boxBlur': {
      const radius = p.radius * p.iterations
      return { x: radius, y: radius }
    }
    case 'motionBlur': {
      const radians = p.angle * Math.PI / 180
      const radius = (direction: number) => Math.abs(direction) < 1e-12 ? 0 : Math.ceil(p.length * Math.abs(direction) / 2) + 1
      return { x: radius(Math.cos(radians)), y: radius(Math.sin(radians)) }
    }
    default: return { x: 0, y: 0 }
  }
}

type RGB = readonly [number, number, number]

/** Adjust a straight display-sRGB triplet by V2 HSL deltas, maintaining hue
 * wrap and achromatic inputs. The SDR domain is explicit at this operator. */
function adjustHsl([r, g, b]: RGB, p: Record<string, number>): RGB {
  const min = Math.min(r, g, b), max = Math.max(r, g, b), delta = max - min
  const initialLight = (min + max) / 2, denominator = 1 - Math.abs(2 * initialLight - 1)
  const hue = delta <= IMAGE_ALPHA_EPSILON ? 0
    : (max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4)
  const shifted = ((hue + p.hue / 60) % 6 + 6) % 6
  const saturation = delta > IMAGE_ALPHA_EPSILON && denominator > IMAGE_ALPHA_EPSILON ? delta / denominator : 0
  const light = p.lightness >= 0
    ? initialLight + p.lightness * (1 - initialLight) : initialLight * (1 + p.lightness)
  const chroma = (1 - Math.abs(2 * light - 1)) * clampUnit(saturation * (1 + p.saturation))
  const x = chroma * (1 - Math.abs(shifted % 2 - 1)), shift = light - chroma / 2
  switch (Math.floor(shifted)) {
    case 0: return [chroma + shift, x + shift, shift]
    case 1: return [x + shift, chroma + shift, shift]
    case 2: return [shift, chroma + shift, x + shift]
    case 3: return [shift, x + shift, chroma + shift]
    case 4: return [x + shift, shift, chroma + shift]
    default: return [chroma + shift, shift, x + shift]
  }
}

const FLOAT32_MAX = 3.4028234663852886e38

/** Map straight RGB channels, preserve source alpha and blend the effect amount
 * in canonical linear premultiplied RGBA. Reject finite-double values beyond float32. */
function pointEffect(input: Float32Array, width: number, effect: ImageEffect, options: ImageKernelOptions): Float32Array {
  const p = effect.params, operator = effect.operator
  const display = imageEffectDefinition(operator).space === 'display-srgb-v1'
  const exposure = operator === 'exposure' ? 2 ** p.ev : 1
  const apply = operator === 'levels' ? (value: number) => p.outBlack + (p.outWhite - p.outBlack)
    * clampUnit((value - p.inBlack) / (p.inWhite - p.inBlack)) ** (1 / p.gamma)
    : operator === 'gainOffsetGamma' ? (value: number) => Math.max(0, p.gain * value + p.offset) ** (1 / p.gamma)
      : (value: number) => value * exposure
  return writeImageKernelBuffer(input.length, options, output => {
    for (let index = 0; index < input.length; index += 4) {
      if (index % (width * 4) === 0) options.check?.()
      const alpha = input[index + 3]
      output[index + 3] = alpha
      if (alpha <= IMAGE_ALPHA_EPSILON) {
        for (let color = 0; color < 3; color++) output[index + color] = 0
        continue
      }
      if (operator === 'hsl') {
        const straight = (channel: number) => clampUnit(linearToSrgb(input[index + channel] / alpha))
        const rgb = adjustHsl([straight(0), straight(1), straight(2)], p)
        for (let color = 0; color < 3; color++) {
          const component = input[index + color], next = srgbToLinear(rgb[color]) * alpha
          output[index + color] = component + effect.amount * (next - component)
        }
        continue
      }
      for (let color = 0; color < 3; color++) {
        const component = input[index + color]
        if (p.channel && p.channel !== color + 1) { output[index + color] = component; continue }
        const straight = component / alpha
        const filtered = apply(display ? linearToSrgb(straight) : straight)
        const next = (display ? srgbToLinear(filtered) : filtered) * alpha
        const mixed = component + effect.amount * (next - component)
        if (!Number.isFinite(mixed) || Math.abs(mixed) > FLOAT32_MAX) throw new RangeError('Image effect exceeds float32 range')
        output[index + color] = mixed
      }
    }
  })
}

/** Evaluate one validated effect over a linear premultiplied RGBA surface.
 * Identity returns the borrowed input. Modified output belongs to the caller.
 * Failure and cancellation return all scratch through the supplied allocator. */
export function applyImageEffect(
  input: Float32Array, width: number, height: number, effect: ImageEffect, options: ImageKernelOptions = {},
): Float32Array {
  if (identity(effect)) return input
  const definition = imageEffectDefinition(effect.operator)
  const boundary = effect.boundary ?? definition.boundary
  if (!boundary) return pointEffect(input, width, effect, options)
  const p = effect.params
  const output = effect.operator === 'gaussianBlur' ? gaussianBlur(input, width, height, 4, p.sigma, boundary, options)
    : effect.operator === 'boxBlur' ? boxBlur(input, width, height, 4, p.radius, p.iterations, boundary, options)
      : motionBlur(input, width, height, 4, p.length, p.angle, p.samples, boundary, options)
  if (effect.amount === 1) return output
  try {
    for (let index = 0; index < output.length; index++) {
      if (index % (width * 4) === 0) options.check?.()
      output[index] = input[index] + effect.amount * (output[index] - input[index])
    }
    return output
  } catch (error) {
    options.release?.(output)
    throw error
  }
}
