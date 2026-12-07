import { describe, expect, it } from 'vitest'
import type { Track } from '../../types'
import { evaluateNumericTrack } from '../../evaluator'
import { curveKeyChanges, simplifyCurveKeys } from '../curveKeyTools'
import { curveTangentChanges, type CurveTangentOptions } from '../curveTangentTools'

function curve(values: number[], target = 'layers.object.transform.x', times = values.map((_value, index) => 100 * index)): Track {
  return { target, keyframes: values.map((value, index) => ({ id: String(index), value, timeMs: times[index], easing: { type: 'linear' } })) }
}
const controls: CurveTangentOptions = { preset: 'tcb', side: 'both', clampOvershoot: false, tension: 0, continuity: 0, bias: 0 }

describe('curve timing and shape tools', () => {
  it('unwraps Euler seam crossing while retaining intentional turns', () => {
    const target = 'layers.object.transform.rotationDeg'
    const selected = new Set(['0', '1', '2'])
    expect(curveKeyChanges([curve([179, -179, -178], target)], selected, 'euler-filter', 1)
      .map(item => item.keyframe.value)).toEqual([181, 182])
    expect(curveKeyChanges([curve([0, 360, 720], target)], selected, 'euler-filter', 1)).toEqual([])
  })

  it('uses TCB one-sided weights with property units per time unit', () => {
    const track = curve([10, 40, 50], undefined, [0, 6, 12])
    const { changes } = curveTangentChanges([track], new Set(['1']), { ...controls, continuity: 1 })
    const incoming = changes[0].keyframe.easing.bezier!
    const outgoing = changes[1].keyframe.easing.bezier!
    expect((1 - incoming.cy2) / (1 - incoming.cx2) * 5).toBeCloseTo(10 / 6)
    expect(outgoing.cy1 / outgoing.cx1 * (10 / 6)).toBeCloseTo(5)
  })

  it('sets zero Auto slopes at a local extremum without overshooting', () => {
    const track = curve([0, 10, 3])
    const { changes } = curveTangentChanges([track], new Set(['1']), { ...controls, preset: 'auto', clampOvershoot: true })
    const byId = new Map(changes.map(change => [change.keyframe.id, change.keyframe]))
    const next = { ...track, keyframes: track.keyframes.map(key => byId.get(key.id) ?? key) }
    expect(changes[0].keyframe.easing.bezier?.cy2).toBe(1)
    expect(changes[1].keyframe.easing.bezier?.cy1).toBe(0)
    for (let sample = 0; sample <= 200; sample += .25) expect(evaluateNumericTrack(next, sample)).toBeLessThanOrEqual(10)
  })

  it('simplifies linear knots with a subframe error bound and keeps boundary identities', () => {
    const track = curve([0, .31, .7, 1], undefined, [0, .3, .7, 1])
    const result = simplifyCurveKeys(track, new Set(['0', '1', '2', '3']), .02)
    expect(result.track.keyframes.map(key => key.id)).toEqual(['0', '3'])
    expect(result.maxError).toBeCloseTo(.01, 10)
    expect(result.worstTimeMs).toBe(.3)
    expect(result.removed).toBe(2)
  })
})
