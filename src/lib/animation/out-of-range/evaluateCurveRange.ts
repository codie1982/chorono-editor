import type { AnimatableValue, Keyframe } from '../../types'
import { isColorTarget, isVec2 } from '../typedValues'
import { linearOutOfRangeValue, pingPongTime, wrapTime } from './resolvers'
import type { OutOfRangeSettings } from './types'

function extendValue(value: AnimatableValue | null, start: AnimatableValue | null, end: AnimatableValue | null,
  cycle: number, target: string): AnimatableValue | null {
  if (isColorTarget(target)) return value
  if (typeof value === 'number' && typeof start === 'number' && typeof end === 'number') return value + (end - start) * cycle
  if (isVec2(value) && isVec2(start) && isVec2(end)) {
    return { x: value.x + (end.x - start.x) * cycle, y: value.y + (end.y - start.y) * cycle }
  }
  return value
}

/**
 * Estimate the one-sided derivative of the evaluated scalar signal in units/ms.
 * The three interior samples avoid crossing a Hold discontinuity at the exact
 * boundary. The step stays within the nearest key interval and is quadratic-
 * exact for smooth input through the sampled neighborhood.
 */
function boundarySlope(sample: (timeMs: number) => AnimatableValue | null, boundary: number, direction: 1 | -1,
  duration: number, keys: readonly Keyframe[]): number {
  const neighbor = direction === 1 ? keys.find(key => key.timeMs > boundary)?.timeMs
    : keys.findLast(key => key.timeMs < boundary)?.timeMs
  const step = Math.min(duration * 1e-4, neighbor == null ? Infinity : Math.abs(neighbor - boundary) / 4)
  if (step <= Number.EPSILON * Math.max(1, Math.abs(boundary)) * 64) return 0
  const a = sample(boundary + direction * step)
  const b = sample(boundary + direction * step * 2)
  const c = sample(boundary + direction * step * 3)
  if (typeof a !== 'number' || typeof b !== 'number' || typeof c !== 'number') return 0
  const slope = direction * (8 * (b - a) - 3 * (c - a)) / (2 * step)
  return Number.isFinite(slope) ? slope : 0
}

/**
 * Sample an explicit version-2 range in local milliseconds. The callback is
 * the normal in-range signal evaluator with range processing disabled. Cycles
 * use floor-based signed indices. Loop blends only across the requested seam
 * or trailing span after the last key. Typed channels retain hold behavior.
 */
export function evaluateCurveRange(settings: OutOfRangeSettings, keys: readonly Keyframe[], target: string,
  timeMs: number, sample: (timeMs: number) => AnimatableValue | null): AnimatableValue | null {
  const start = settings.rangeStartMs ?? keys[0]?.timeMs
  const end = settings.rangeEndMs ?? keys.at(-1)?.timeMs
  if (start == null || end == null) return sample(timeMs)
  const duration = end - start
  if (duration <= 0) return sample(start)
  const seam = Math.max(0, Math.min(duration, settings.loopBlendMs ?? end - (keys.at(-1)?.timeMs ?? end)))
  const sampleLoop = (time: number) => {
    if (!seam || time < end - seam) return sample(time)
    const from = sample(end - seam), to = sample(start)
    const weight = Math.max(0, Math.min(1, (time - (end - seam)) / seam))
    return typeof from === 'number' && typeof to === 'number' && !isColorTarget(target)
      ? from + (to - from) * weight : weight === 1 ? to : sample(time)
  }
  if (timeMs >= start && timeMs <= end) return settings.after === 'loop' ? sampleLoop(timeMs) : sample(timeMs)
  const after = timeMs > end
  const boundary = after ? end : start
  const mode = after ? settings.after : settings.before
  switch (mode) {
    case 'cycle': return sample(wrapTime(timeMs, start, end))
    case 'loop': return sampleLoop(wrapTime(timeMs, start, end))
    case 'pingPong': return sample(pingPongTime(timeMs, start, end))
    case 'relativeRepeat': {
      const wrapped = wrapTime(timeMs, start, end)
      const value = sample(wrapped), cycle = Math.floor((timeMs - start) / duration)
      if (settings.relativeMode === 'velocityDelta' && typeof value === 'number' && !isColorTarget(target)) {
        return value + boundarySlope(sample, boundary, after ? -1 : 1, duration, keys) * duration * cycle
      }
      return extendValue(value, sample(start), sample(end), cycle, target)
    }
    case 'linear': {
      const value = sample(boundary)
      return typeof value === 'number' && !isColorTarget(target)
        ? linearOutOfRangeValue(timeMs, start, end, value, boundarySlope(sample, boundary, after ? -1 : 1, duration, keys), after)
        : value
    }
    default: return sample(boundary)
  }
}
