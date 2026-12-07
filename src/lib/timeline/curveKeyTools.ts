import { simplifyRDP } from '../animation/baking/simplify'
import { isScalarNumericTrack } from '../animation/typedValues'
import { createNumericTrackSampler } from '../evaluator'
import type { Track } from '../types'
import type { CurveKeyframeChange } from './curveEditing'
import { compareKeyTime } from './authoring/keyTimePolicy'
import { curveGenerationBounds } from './curveKeyGeneration'

export type CurveKeyTool = 'average' | 'flatten' | 'even-spacing' | 'scale-value' | 'euler-filter'

/** Apply a bulk value/time operation separately for each scalar channel.
 * Equal spacing preserves the first/last selected times. Scale Value uses
 * the first selected value as the pivot. Euler Filter unwraps short steps
 * crossing the ±180° seam, preserving authored full turns and winding. */
export function curveKeyChanges(tracks: readonly Track[], selected: ReadonlySet<string>, tool: CurveKeyTool, factor: number): CurveKeyframeChange[] {
  if (tool === 'scale-value' && !Number.isFinite(factor)) throw new Error('Enter a finite value scale factor.')
  const changes: CurveKeyframeChange[] = []
  for (const track of tracks) {
    if (!isScalarNumericTrack(track)) continue
    if (tool === 'euler-filter' && !/\.(rotation\.[xyz]|rotationDeg|yaw|pitch|roll)$/.test(track.target)) continue
    const keys = track.keyframes.filter(key => selected.has(key.id) && typeof key.value === 'number').sort(compareKeyTime)
    if (keys.length < 2) continue
    const first = keys[0].value as number
    const timeSpan = keys.at(-1)!.timeMs - keys[0].timeMs
    const average = tool === 'average' ? keys.reduce((sum, key) => sum + (key.value as number) / keys.length, 0) : 0
    let previous = first, offset = 0
    keys.forEach((key, index) => {
      const original = key.value as number
      let { timeMs } = key, value = original
      switch (tool) {
        case 'even-spacing': timeMs = keys[0].timeMs + timeSpan * index / (keys.length - 1); break
        case 'average': value = average; break
        case 'flatten': value = first; break
        case 'scale-value': value = first + (original - first) * factor; break
        case 'euler-filter': {
          const step = original - previous
          if (Math.abs(original) > 180 || Math.abs(previous) > 180 || Math.abs(step) >= 360) offset = 0
          else if (Math.abs(step) > 180) offset -= Math.sign(step) * 360
          previous = original
          value += offset
          break
        }
      }
      if (!Number.isFinite(value)) throw new Error('The edit exceeds the numeric range.')
      if (timeMs !== key.timeMs || value !== original) changes.push({ target: track.target, keyframe: { ...key, timeMs, value } })
    })
  }
  return changes
}

/**
 * Simplify a contiguous region of scalar, linear keys using the existing
 * vertical-error RDP metric. Checking all original knots bounds absolute
 * error everywhere in the region, including subframes, because the
 * difference of two piecewise-linear signals is piecewise linear.
 * Returns stable surviving key IDs and the largest observed absolute error.
 */
export function simplifyCurveKeys(track: Track, selected: ReadonlySet<string>, tolerance: number):
  { track: Track; removed: number; maxError: number; worstTimeMs: number } {
  if (!Number.isFinite(tolerance) || tolerance <= 0 || !curveGenerationBounds(track)) {
    throw new Error('Simplify needs a positive tolerance and a plain scalar curve.')
  }
  const keys = [...track.keyframes].sort(compareKeyTime)
  const first = keys.findIndex(key => selected.has(key.id)), last = keys.findLastIndex(key => selected.has(key.id))
  if (first < 0 || last - first < 2 || keys.slice(first, last + 1).some(key => !selected.has(key.id))) {
    throw new Error('Select at least three consecutive keys per channel.')
  }
  const picked = keys.slice(first, last + 1)
  if (picked.length > 20_000 || picked.some((key, index) => index > 0 && key.timeMs <= picked[index - 1].timeMs
    || index < picked.length - 1 && key.tangentMode !== 'linear' && key.easing.type !== 'linear')) {
    throw new Error('Simplify supports distinct linear key times. Bake non-linear curves first.')
  }
  const samples = picked.map(key => ({ timeMs: key.timeMs, value: key.value as number }))
  let low = Infinity, high = -Infinity
  for (const { value } of samples) { low = Math.min(low, value); high = Math.max(high, value) }
  const retained = new Set(simplifyRDP(samples, tolerance / Math.max(1e-9, high - low),
    { metric: 'value', maxComparisons: 2_000_000 }).map(sample => sample.timeMs))
  const next = { ...track, keyframes: [...keys.slice(0, first), ...picked.filter(key => retained.has(key.timeMs)), ...keys.slice(last + 1)] }
  const sample = createNumericTrackSampler({ ...next, outOfRange: undefined })
  let maxError = 0, worstTimeMs = samples[0].timeMs
  for (const { timeMs, value } of samples) {
    const error = Math.abs((sample(timeMs) ?? value) - value)
    if (error > maxError) { maxError = error; worstTimeMs = timeMs }
  }
  return { track: next, removed: picked.length - retained.size, maxError, worstTimeMs }
}
