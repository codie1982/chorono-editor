import type { Keyframe, Track } from '../types'
import { compareKeyTime } from './authoring/keyTimePolicy'
import type { CurveKeyframeChange } from './curveEditing'

type ScalarKey = Keyframe & { value: number }
export type CurveTangentPreset = 'auto' | 'smooth' | 'linear' | 'slow' | 'fast' | 'step' | 'tcb'
export type CurveTangentSide = 'in' | 'out' | 'both'

export interface CurveTangentOptions {
  preset: CurveTangentPreset
  side: CurveTangentSide
  clampOvershoot: boolean
  tension: number
  continuity: number
  bias: number
}

const derivative = (a: ScalarKey, b: ScalarKey) => (b.value - a.value) / (b.timeMs - a.timeMs)

/** Compute a physical slope in channel units/ms. Auto uses a weighted
 * harmonic mean with zero slope at an extremum. TCB uses the classical
 * neighboring-secant weights with the actual interval in each secant. */
function nodeSlope(keys: readonly ScalarKey[], index: number, outgoing: boolean, options: CurveTangentOptions): number {
  const a = keys[index - 1], b = keys[index], c = keys[index + 1]
  const left = a ? derivative(a, b) : derivative(b, c)
  const right = c ? derivative(b, c) : left
  const segmentSlope = outgoing ? right : left
  switch (options.preset) {
    case 'linear': return segmentSlope
    case 'slow': return 0
    case 'fast': return segmentSlope * 1.75
    case 'smooth': return a && c ? derivative(a, c) : segmentSlope
    case 'tcb': {
      const { tension, continuity, bias } = options
      const sign = outgoing ? 1 : -1
      return (1 - tension) / 2 * ((1 + sign * continuity) * (1 + bias) * left
        + (1 - sign * continuity) * (1 - bias) * right)
    }
    default: {
      if (!a || !c) return segmentSlope
      if (left * right <= 0) return 0
      const before = b.timeMs - a.timeMs, after = c.timeMs - b.timeMs
      const w1 = 2 * after + before, w2 = after + 2 * before
      return (w1 + w2) / (w1 / left + w2 / right)
    }
  }
}

/** Convert a selected key's incoming/outgoing tangent to the existing
 * normalized weighted Bézier segment. Opposite controls stay authored when
 * possible. Clamp Y controls to the endpoint convex hull when overshoot is
 * disabled. Equal-value segments can represent a flat result only. */
export function curveTangentChanges(tracks: readonly Track[], selected: ReadonlySet<string>, options: CurveTangentOptions):
  { changes: CurveKeyframeChange[]; flatSegments: number } {
  if (options.preset === 'tcb' && ![options.tension, options.continuity, options.bias].every(value => Number.isFinite(value) && Math.abs(value) <= 1)) {
    throw new Error('Tension, continuity and bias must be between −1 and 1.')
  }
  const changes: CurveKeyframeChange[] = []
  let flatSegments = 0
  for (const track of tracks) {
    if (track.keyframes.some(key => typeof key.value !== 'number' || !Number.isFinite(key.value))) continue
    const keys = [...track.keyframes].sort(compareKeyTime) as ScalarKey[]
    for (let index = 0; index + 1 < keys.length; index++) {
      const a = keys[index], b = keys[index + 1]
      const outgoing = options.side !== 'in' && selected.has(a.id)
      const incoming = options.side !== 'out' && selected.has(b.id)
      if ((!outgoing && !incoming) || b.timeMs <= a.timeMs) continue
      if (options.preset === 'step') {
        changes.push({ target: track.target, keyframe: { ...a, tangentMode: 'broken', easing: {
          type: 'hold', ...(!outgoing && incoming ? { holdSide: 'right' as const } : {}),
        } } })
        continue
      }
      const secant = derivative(a, b)
      const left = outgoing ? nodeSlope(keys, index, true, options) : 0
      const right = incoming ? nodeSlope(keys, index + 1, false, options) : 0
      if (!Number.isFinite(left) || !Number.isFinite(right) || !Number.isFinite(secant)) throw new Error('Tangents need distinct finite key times.')
      if (secant === 0) {
        if (left || right) flatSegments++
        continue
      }
      const original = a.tangentMode === 'linear' ? undefined : a.easing.bezier
      const cx1 = original?.cx1 ?? 1 / 3, cx2 = original?.cx2 ?? 2 / 3
      const cy1 = outgoing ? cx1 * left / secant : original?.cy1 ?? defaultY(a, true, cx1)
      const cy2 = incoming ? 1 - (1 - cx2) * right / secant : original?.cy2 ?? defaultY(a, false, cx2)
      const limit = (value: number) => options.clampOvershoot ? Math.max(0, Math.min(1, value)) : value
      if (!Number.isFinite(cy1) || !Number.isFinite(cy2)) throw new Error('The requested tangent exceeds the numeric range.')
      changes.push({ target: track.target, keyframe: { ...a, tangentMode: 'broken', easing: {
        type: 'customBezier', bezier: { cx1, cy1: limit(cy1), cx2, cy2: limit(cy2) },
      } } })
    }
  }
  return { changes, flatSegments }
}

function defaultY(key: Keyframe, outgoing: boolean, x: number): number {
  if (key.tangentMode === 'linear') return x
  if (key.easing.type === 'easeIn') return 0
  if (key.easing.type === 'easeOut') return 1
  if (key.easing.type === 'easeInOut') return outgoing ? 0 : 1
  return x
}
