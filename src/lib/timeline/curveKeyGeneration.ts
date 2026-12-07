import { DEFAULT_NOISE_PARAMS, DEFAULT_WAVEFORM_PARAMS } from '../animation/controllers/types'
import { sampleNoise, sampleWaveform } from '../animation/controllers/sample'
import { sampleBakeSignal } from '../animation/baking/bakeSampling'
import { validateBakeOptions, type BakeOptions } from '../animation/baking/BakeOptions'
import { createNumericTrackSampler } from '../evaluator'
import { evaluateExpression, parseExpression } from '../core/expression/expressionEvaluator'
import { EXPRESSION_CONSTANTS } from '../expression/properties/PropertyExpression'
import type { Keyframe, Track } from '../types'
import { compareKeyTime, KEY_TIME_EPSILON_MS, sameKeyTime } from './authoring/keyTimePolicy'
import { insertCurveKeyframe } from './curveEditing'

export interface CurveKeyGenerationOptions extends Pick<BakeOptions, 'startMs' | 'endMs' | 'fps'> {
  shape: 'sine' | 'noise' | 'expression'
  amplitude: number
  frequency: number
  phaseDegrees: number
  seed: number
  replaceInterior: boolean
  formula?: string
}

/** Return the keyed span of an editable scalar curve, in local milliseconds.
 * A live signal stack requires its own bake so samples are never fed through
 * the same modifiers a second time. */
export function curveGenerationBounds(track: Track): readonly [number, number] | null {
  if (track.keyframes.length < 2 || track.controller && track.controller.type !== 'keyframe'
    || track.easeCurve || track.timeWarp || track.multiplierCurve || track.modifiers?.some(modifier => modifier.enabled)) return null
  let start = Infinity, end = -Infinity
  for (const key of track.keyframes) {
    if (typeof key.value !== 'number' || !Number.isFinite(key.value) || !Number.isFinite(key.timeMs)
      || key.segmentModifiers?.some(modifier => modifier.enabled)) return null
    start = Math.min(start, key.timeMs)
    end = Math.max(end, key.timeMs)
  }
  return end - start > KEY_TIME_EPSILON_MS ? [start, end] : null
}

/**
 * Generate linear keys from the authored scalar curve plus a procedural
 * offset. Frequency is Hz and phase is in degrees, measured from startMs.
 * One-octave seeded value noise is deterministic for any sample order.
 * Preserve boundary values and split boundary segments to keep interpolation
 * outside the edit unchanged. Kept interior keys win over generated samples
 * at equal times. The returned track borrows unaffected keys and their IDs.
 */
export function generateCurveKeys(
  source: Track, options: CurveKeyGenerationOptions, nextId: () => string,
): { track: Track; generatedIds: string[]; sampleCount: number; removedCount: number } {
  const { startMs, endMs, fps, amplitude, frequency, phaseDegrees, seed, replaceInterior } = options
  const bounds = curveGenerationBounds(source)
  if (!bounds) throw new Error('Choose a scalar curve with at least two keys and no active signal processors.')
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < bounds[0] || endMs > bounds[1] || endMs <= startMs) {
    throw new Error('Choose a positive interval within this channel’s first and last key.')
  }
  if (options.shape !== 'expression' && (!Number.isFinite(amplitude) || amplitude < 0
    || !Number.isFinite(frequency) || frequency <= 0 || frequency >= fps / 2
    || !Number.isFinite(phaseDegrees) || !Number.isInteger(seed) || seed < -2147483648 || seed > 2147483647)) {
    throw new Error('Use a nonnegative amplitude, a frequency below half the sample rate, a finite phase and a 32-bit integer seed.')
  }
  let working = source
  for (const boundary of [startMs, endMs]) {
    if (working.keyframes.some(key => sameKeyTime(key.timeMs, boundary))) continue
    const split = insertCurveKeyframe(working, boundary, nextId, { roundTimeMs: false })
    if (!split.ok) throw new Error(split.reason)
    working = split.track
  }
  const sampleSource = createNumericTrackSampler({ ...source, outOfRange: undefined })
  const wave = { ...DEFAULT_WAVEFORM_PARAMS, amplitude, frequency, phase: phaseDegrees * Math.PI / 180 }
  const noise = { ...DEFAULT_NOISE_PARAMS, strength: amplitude, frequency, seed }
  const bake = { startMs, endMs, fps, tolerance: 0 }
  const formula = options.formula ?? ''
  const expression = options.shape === 'expression' ? parseExpression(formula) : null
  if (expression && (validateBakeOptions(bake) + 1) * (64 + Math.min(1024, formula.length)) > 2_000_000) {
    throw new Error('Expression sampling exceeds the work limit. Reduce the interval or sample rate.')
  }
  const samples = sampleBakeSignal(timeMs => {
    const baseline = sampleSource(timeMs)
    if (baseline == null) throw new Error('The source curve has no finite value at this time.')
    const seconds = (timeMs - startMs) / 1000
    const offset = expression ? evaluateExpression(expression, { ...EXPRESSION_CONSTANTS, timeSec: seconds, timeMs: timeMs - startMs,
      timeNormalized: (timeMs - startMs) / (endMs - startMs), value: baseline })
      : options.shape === 'sine' ? sampleWaveform(wave, seconds) : sampleNoise(noise, seconds)
    if (!Number.isFinite(baseline + offset)) throw new Error('The generated value exceeds the numeric range.')
    return baseline + offset
  }, bake)
  const retained = working.keyframes.filter(key => !replaceInterior || key.timeMs <= startMs + KEY_TIME_EPSILON_MS
    || key.timeMs >= endMs - KEY_TIME_EPSILON_MS).sort(compareKeyTime)
  const generated: Keyframe[] = []
  let index = 0
  for (const sample of samples.slice(1, -1)) {
    while (index < retained.length && retained[index].timeMs < sample.timeMs - KEY_TIME_EPSILON_MS) index++
    if (index < retained.length && sameKeyTime(retained[index].timeMs, sample.timeMs)) continue
    generated.push({ id: nextId(), ...sample, easing: { type: 'linear' } })
  }
  if (generated.length === 0) throw new Error('No new sample fits this interval. Increase the sample rate or widen the interval.')
  const keyframes = [...retained.map(key => sameKeyTime(key.timeMs, startMs) ? { ...key, easing: { type: 'linear' as const } } : key),
    ...generated].sort(compareKeyTime)
  return {
    track: { ...source, keyframes }, generatedIds: generated.map(key => key.id),
    sampleCount: samples.length,
    removedCount: source.keyframes.filter(key => replaceInterior && key.timeMs > startMs + KEY_TIME_EPSILON_MS
      && key.timeMs < endMs - KEY_TIME_EPSILON_MS).length,
  }
}
