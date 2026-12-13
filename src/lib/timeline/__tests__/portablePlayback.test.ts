import { describe, expect, it } from 'vitest'
import { createNumericTrackSampler, evaluateNumericTrack } from '../../evaluator'
import { insertCurveKeyframe } from '../curveEditing'
import type { Track } from '../../types'

/** Independent quarter, midpoint and three-quarter fractions for the built-in cubic curves. */
const factors = {
  hold: [0, 0, 0], linear: [1/4, 1/2, 3/4], easeIn: [1/64, 1/8, 27/64],
  easeOut: [37/64, 7/8, 63/64], easeInOut: [1/16, 1/2, 15/16],
}
const segments = {
  decreasing: [100, 0], negative: [-90, -30], constant: [3, 3], symmetric: [-1, 1],
  alpha: [0, 1], rotation: [350, 370], mirrored: [1, -1], offset: [0.125, 1.625],
  descendingNegative: [-1, -45], zeroEnd: [-100, 0], zeroStart: [0, -9], large: [4096, 16384],
}
for (const type of Object.keys(factors) as (keyof typeof factors)[]) describe(type + ' signal', () => {
  for (const [label, [a,b]] of Object.entries(segments)) it('retains ' + label + ' values after splitting a segment', () => {
    const track: Track = { target: 'layers.tile.transform.x', keyframes: [
      { id: 'start', timeMs: 125, value: a, easing: { type } },
      { id: 'end', timeMs: 525, value: b, easing: { type: 'linear' } },
    ] }
    let id = 0
    const split = insertCurveKeyframe(track, 225, () => 'insert-' + ++id)
    if (!split.ok) throw Error(split.reason)
    const saved: Track = JSON.parse(JSON.stringify(split.track))
    const sample = createNumericTrackSampler(saved)
    const points = [0, ...factors[type], 1]
    for (const i of [0, 3, 1, 4, 2]) {
      const time = 125 + i * 100
      const expected = a + (b - a) * points[i]
      expect(evaluateNumericTrack(track, time)).toBeCloseTo(expected, 7)
      expect(sample(time)).toBeCloseTo(expected, 7)
    }
    expect(track.keyframes.map(k => k.id)).toEqual(['start', 'end'])
  })
})
