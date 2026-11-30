import { describe, expect, it } from 'vitest'
import { ParticleEmissionAccumulator } from '../runtime/ParticleEmissionAccumulator'
import { SimulationClock } from '@/lib/simulation/SimulationClock'

describe('stateful particle fractional emission', () => {
  it.each([30, 60, 120])('schedules 2 births and 0.5 remainder at 2.5 particle/s over 1 second (%i Hz)', stepHz => {
    const clock = new SimulationClock({ durationMs: 1000, stepHz, sampleFps: 30 })
    const accumulator = new ParticleEmissionAccumulator(), births: { serial: number; time: number }[] = []
    for (let tick = 1; tick <= clock.totalTicks; tick++) {
      const schedule = accumulator.advance(2.5, clock.stepDurationMs / 1000, 10)
      for (let i = 0; i < schedule.count; i++) births.push({
        serial: schedule.firstBirthSerial + i,
        time: clock.timeMsForTick(tick - 1) / 1000 + schedule.firstOffsetSeconds + i * schedule.intervalSeconds,
      })
    }
    expect(births.map(birth => birth.serial)).toEqual([1, 2])
    expect(births[0].time).toBeCloseTo(0.4, 12)
    expect(births[1].time).toBeCloseTo(0.8, 12)
    expect(accumulator.remainder).toBeCloseTo(0.5, 12)
  })

  it('does not lose the integer-boundary birth after 600 ticks', () => {
    const accumulator = new ParticleEmissionAccumulator()
    let count = 0
    for (let tick = 0; tick < 600; tick++) count += accumulator.advance(2.5, 1 / 60, 100).count
    expect(count).toBe(25)
    expect(accumulator.remainder).toBe(0)
  })

  it('places multiple births inside the active interval instead of aging them for a whole step', () => {
    const schedule = new ParticleEmissionAccumulator().advance(10, 0.25, 3)
    expect(schedule).toEqual({ count: 2, firstBirthSerial: 1, firstOffsetSeconds: 0.1, intervalSeconds: 0.1, remainder: 0.5 })
    expect(0.25 - schedule.firstOffsetSeconds).toBeCloseTo(0.15, 12)
    expect(0.25 - schedule.firstOffsetSeconds - schedule.intervalSeconds).toBeCloseTo(0.05, 12)
  })

  it('preserves serials and state when the explicit stop-on-capacity policy rejects an interval', () => {
    const accumulator = new ParticleEmissionAccumulator()
    accumulator.advance(2.5, 0.2, 0)
    expect(() => accumulator.advance(2.5, 0.6, 1)).toThrow(/capacity exceeded/)
    expect(accumulator.remainder).toBe(0.5)
    const retried = accumulator.advance(2.5, 0.6, 2)
    expect(retried.count).toBe(2)
    expect(retried.firstBirthSerial).toBe(1)
    expect(retried.firstOffsetSeconds).toBe(0.2)
    expect(accumulator.advance(2.5, 0.4, 1).firstBirthSerial).toBe(3)
  })

  it.each([
    [-1, 1, 10], [NaN, 1, 10], [Infinity, 1, 10], [1, -1, 10], [1, Infinity, 10],
    [1, 1, -1], [1, 1, 1.5], [Number.MAX_VALUE, 2, 10], [Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER],
  ])('rejects invalid rate/time/capacity without changing state (%s,%s,%s)', (rate, time, capacity) => {
    const accumulator = new ParticleEmissionAccumulator()
    expect(() => accumulator.advance(rate, time, capacity)).toThrow(RangeError)
    expect(accumulator.remainder).toBe(0)
    expect(accumulator.advance(1, 1, 1).firstBirthSerial).toBe(1)
  })

  it('accepts zero rate/duration and starts a fresh serial sequence in a new generation', () => {
    const a = new ParticleEmissionAccumulator()
    expect(a.advance(0, 2, 0).count).toBe(0)
    expect(a.advance(2, 0, 0).count).toBe(0)
    a.advance(1, 1, 1)
    expect(new ParticleEmissionAccumulator().advance(1, 1, 1).firstBirthSerial).toBe(1)
  })
})
