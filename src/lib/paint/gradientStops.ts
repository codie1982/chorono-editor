import type { GradientFill, GradientStop } from '../types'
import { parseAnimatableColor, animatableColorToCss } from '../color/ColorValue'
import { lerpColor } from '../color/interpolateColor'

export const MAX_GRADIENT_STOPS = 256

/** Clamp a gradient parameter to the authored ramp's domain. */
export function clampGradientOffset(offset: number): number {
  return Math.max(0, Math.min(1, offset))
}

/** Sort clamped offsets for paint and hit testing while retaining authored
 * indices and stable order at coincident stops. Never reorder source. */
export function orderedGradientStops(gradient: GradientFill) {
  return gradient.stops.map((stop, index) => ({ ...stop, index, offset: clampGradientOffset(stop.offset) }))
    .sort((a, b) => a.offset - b.offset)
}

/** Resolve a stop's CSS color with its explicit alpha applied. */
export function gradientStopColor(stop: GradientStop): string {
  if (stop.opacity === undefined) return stop.color
  const color = parseAnimatableColor(stop.color)
  if (!color) throw new Error('Gradient stop alpha requires a valid color.')
  return animatableColorToCss({ ...color, a: color.a * Math.max(0, Math.min(100, stop.opacity)) / 100 })
}

/** Sample sorted, expanded stops on a normalized ramp. Exact coincident
 * positions take the last color at that offset, preserving authored edges. */
export function sampleGradientColor(stops: readonly GradientStop[], offset: number): string {
  let left = 0
  while (left + 1 < stops.length && stops[left + 1].offset <= offset) left++
  const a = stops[left], b = stops[left + 1]
  if (!a) return '#ffffff'
  if (!b || offset <= a.offset) return a.color
  const t = (offset - a.offset) / (b.offset - a.offset)
  const first = parseAnimatableColor(a.color), last = parseAnimatableColor(b.color)
  return first && last ? animatableColorToCss(lerpColor(first, last, t)) : t < 0.5 ? a.color : b.color
}

/** Expand optional midpoint hints into ordinary paint stops. The mix is
 * piecewise linear, with the equal color mix at the hinted fraction of its
 * segment. A default hint or zero-length segment needs no extra stop.
 * Reflection mirrors the expanded half-ramp without modifying source. */
export function gradientStops(gradient: GradientFill): GradientStop[] {
  const authored = orderedGradientStops(gradient)
  const stops = authored.flatMap((stop, index) => {
    const left = { offset: stop.offset, color: gradientStopColor(stop) }
    const next = authored[index + 1], midpoint = stop.midpoint ?? 0.5
    if (!next || next.offset === stop.offset || midpoint === 0.5) return [left]
    const right = { offset: next.offset, color: gradientStopColor(next) }
    const mix = sampleGradientColor([left, right], (left.offset + right.offset) / 2)
    return [left, { offset: left.offset + (right.offset - left.offset) * midpoint, color: mix }]
  })
  if (gradient.type !== 'reflected') return stops
  return [...stops.map(stop => ({ ...stop, offset: (1 - stop.offset) / 2 })).reverse(),
    ...stops.map(stop => ({ ...stop, offset: (1 + stop.offset) / 2 }))]
}

/** Append a stop using the current ramp color, retaining existing source
 * indices. Reflected gradients store only the positive half of their ramp. */
export function addGradientStop(gradient: GradientFill, offset: number): GradientFill {
  if (gradient.stops.length >= MAX_GRADIENT_STOPS) return gradient
  const position = clampGradientOffset(offset)
  const ramp = gradient.type === 'reflected' ? { ...gradient, type: 'linear' as const } : gradient
  const sampled = sampleGradientColor(gradientStops(ramp), position)
  const rgba = parseAnimatableColor(sampled)
  const channels = rgba ? [rgba.r, rgba.g, rgba.b, ...(rgba.a < 255 ? [rgba.a] : [])] : []
  const color = channels.length ? '#' + channels.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('') : sampled
  return { ...gradient, stops: [...gradient.stops, { offset: position, color }] }
}

/** Choose the middle of the widest free interval for keyboard/button insertion. */
export function gradientInsertionOffset(gradient: GradientFill): number {
  const offsets = [0, ...orderedGradientStops(gradient).map(stop => stop.offset), 1]
  let bestStart = 0, bestGap = 0
  for (let i = 1; i < offsets.length; i++) {
    const gap = offsets[i] - offsets[i - 1]
    if (gap > bestGap) { bestStart = offsets[i - 1]; bestGap = gap }
  }
  return bestStart + bestGap / 2
}
