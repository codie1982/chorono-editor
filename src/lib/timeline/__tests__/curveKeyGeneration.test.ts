import { describe, expect, it } from 'vitest'
import { evaluateTrack } from '../../evaluator'
import type { Track } from '../../types'
import { generateCurveKeys, type CurveKeyGenerationOptions } from '../curveKeyGeneration'

const nextIds = () => { let index = 0; return () => `generated-${++index}` }
const options: CurveKeyGenerationOptions = {
  startMs: 0, endMs: 500, fps: 8, shape: 'sine', amplitude: 2, frequency: 2,
  phaseDegrees: 0, seed: 17, replaceInterior: false,
}
const baseline: Track = { target: 'layers.box.transform.x', keyframes: [
  { id: 'start', timeMs: 0, value: 10, easing: { type: 'linear' } },
  { id: 'end', timeMs: 500, value: 10, easing: { type: 'linear' } },
] }

describe('bounded curve key generation', () => {
  it('adds a timeline-local sine in property units with fixed boundary values', () => {
    const result = generateCurveKeys(baseline, options, nextIds())
    expect(result.sampleCount).toBe(5)
    expect(result.track.keyframes.map(key => key.value)).toEqual([10, 12, 10, 8, 10])
    expect(result.track.keyframes[0].id).toBe('start')
    expect(result.track.keyframes.at(-1)).toBe(baseline.keyframes[1])
  })

  it('preserves the exact source shape outside a subframe interval', () => {
    const source: Track = { ...baseline, keyframes: [
      { ...baseline.keyframes[0], value: 4, easing: { type: 'customBezier', bezier: { cx1: .1, cy1: 0, cx2: .4, cy2: 1 } } },
      baseline.keyframes[1],
    ] }
    const result = generateCurveKeys(source, { ...options, startMs: 75.25, endMs: 425.75, fps: 48 }, nextIds())
    for (const time of [0, 20, 71.43, 75.25, 425.75, 430, 480, 500]) {
      expect(evaluateTrack(result.track, time)).toBeCloseTo(evaluateTrack(source, time) as number, 5)
    }
  })

  it('keeps colliding interior keys unless replace is requested and noise is repeatable', () => {
    const middle = { id: 'existing', timeMs: 250, value: 30, easing: { type: 'linear' as const } }
    const source = { ...baseline, keyframes: [baseline.keyframes[0], middle, baseline.keyframes[1]] }
    const noise = { ...options, shape: 'noise' as const }
    const retained = generateCurveKeys(source, noise, nextIds())
    const replaced = generateCurveKeys(source, { ...noise, replaceInterior: true }, nextIds())
    expect(retained.track.keyframes.find(key => key.timeMs === 250)).toBe(middle)
    expect(replaced.track.keyframes.some(key => key.id === 'existing')).toBe(false)
    expect(replaced.removedCount).toBe(1)
    expect(generateCurveKeys(source, noise, nextIds()).track).toEqual(retained.track)
    expect(generateCurveKeys(source, { ...noise, seed: 18 }, nextIds()).track).not.toEqual(retained.track)
  })

  it('samples whitelisted expressions with local time and rejects unknown names', () => {
    const result = generateCurveKeys(baseline, { ...options, shape: 'expression', formula: '2*sin(4*pi*timeSec)' }, nextIds())
    expect(result.track.keyframes.map(key => key.value)).toEqual([10, 12, 10, 8, 10])
    expect(() => generateCurveKeys(baseline, { ...options, shape: 'expression', formula: 'unknown' }, nextIds())).toThrow()
  })
})
