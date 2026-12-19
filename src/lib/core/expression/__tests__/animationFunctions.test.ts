import '@/lib/modes/bootstrap'
import { describe, expect, it } from 'vitest'
import { evaluateTypedExpression, parseExpression, safeEvaluate } from '../expressionEvaluator'
import { validatePropertyExpressionValue } from '@/lib/expression/properties/PropertyExpressionValue'
import { newParticleEmitterLayer } from '@/lib/defaults'

describe('timeline recipes and count validation', () => {
  it.each([
    ['atan2(1,0)', Math.PI / 2], ['rad(90)', Math.PI / 2], ['deg(pi)', 180],
    ['distance(0,0,3,4)',5], ['loop(-1,5)',4], ['pingpong(7,5)',3], ['pingpong(10,5)',0],
    ['easeIn(0.5)',0.25], ['easeOut(0.5)',0.75],
  ] as const)('evaluates %s', (formula, expected) => {
    expect(safeEvaluate(formula, { pi: Math.PI })).toBeCloseTo(expected)
  })
  it('mixes straight RGBA channels without rounding intermediate colors', () => {
    expect(evaluateTypedExpression(parseExpression('mixColor("#ff0000","#0000ff",0.5)'), {}))
      .toEqual({ r: 127.5, g: 0, b: 127.5, a: 255 })
  })
  it.each(['loop(1,0)', 'pingpong(1,-1)', 'random(42)', 'noise(true,0)', 'distance(1,2)', 'sqrt(-1)'])('rejects %s', formula => {
    expect(safeEvaluate(formula, {})).toBeNull()
  })
  it.each(['random(42,t)', 'noise(42,t)', 'wiggle(42,t,3,10)'])('is independent of seek order for %s', formula => {
    const f = (t: number) => safeEvaluate(formula, { t })
    const first = f(0.25)
    expect(first).not.toBeNull()
    expect(f(0.8)).not.toBe(first)
    expect(f(0.25)).toBe(first)
  })
  it('rejects fractional burst counts before saving and accepts rounded samples', () => {
    const layer = newParticleEmitterLayer()
    const validate = (n: number) => validatePropertyExpressionValue(layer, 'particleEmitter.emitter.burstCount', 'number', n, 'constant')
    expect(() => validate(26.5)).toThrow(/26.5.*whole number.*26.*27/)
    expect(() => validate(501)).toThrow()
    expect([0.1,0.5,0.9].map(timeNormalized => validate(safeEvaluate('round(lerp(10,50,timeNormalized))', {timeNormalized})!))).toEqual([14,30,46])
  })
})
