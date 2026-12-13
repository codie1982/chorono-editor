import { describe, expect, it, vi } from 'vitest'
import { SimulationClock } from '../../simulation/SimulationClock'
import { BakeService } from '../BakeService'

/** Expected last tick and inclusive sample count are supplied independently.
 * All time values are local milliseconds. These are the legacy integer-rate cases. */
const schedules = [
  [1000,120,24,120,25], [1000,120,30,120,31], [1000,120,60,120,61], [1000,120,120,120,121],
  [2000,240,24,480,49], [125,120,24,15,4], [250,120,20,30,6], [500,60,30,30,16],
  [1000,1,1,1,2], [1000,1000,125,1000,126], [1000,240,240,240,241], [20,100,50,2,2],
  [10,1000,100,10,2], [5000,25,25,125,126], [3000,90,30,270,91], [4000,48,12,192,49],
  [1000,50,25,50,26], [60000,60,30,3600,1801], [1000,144,48,144,49], [2500,96,24,240,61],
]
it.each(schedules)('samples %i ms at %i Hz and %i fps including both ends', (durationMs, stepHz, sampleFps, ticks, count) => {
  const clock = new SimulationClock({ durationMs, stepHz, sampleFps })
  expect(clock.totalTicks).toBe(ticks)
  const times = clock.sampleTimesMs()
  expect(times).toHaveLength(count)
  expect(times[0]).toBe(0)
  expect(times[count - 1]).toBe(durationMs)
  expect(clock.sampleIndexForTick(ticks)).toBe(count - 1)
  expect(clock.timeMsForTick(ticks)).toBeCloseTo(durationMs, 8)
  if (stepHz > sampleFps) expect(() => clock.sampleIndexForTick(1)).toThrow(/schedule/)
  times[0] = -1
  expect(clock.sampleTimesMs()[0]).toBe(0)
})

it.each(Object.entries({
  durationZero: { durationMs: 0 }, durationNegative: { durationMs: -1 }, durationInvalid: { durationMs: NaN },
  durationInfinite: { durationMs: Infinity }, partialTick: { durationMs: 1001 }, tickOverflow: { durationMs: 1e20 },
  partialSample: { durationMs: 25 }, stepZero: { stepHz: 0 }, negativeStep: { stepHz: -60 },
  fractionalStep: { stepHz: 60.5 }, stepBudget: { stepHz: 1001 }, stepInvalid: { stepHz: NaN },
  stepInfinite: { stepHz: Infinity }, sampleZero: { sampleFps: 0 }, sampleNegative: { sampleFps: -1 },
  fractionalFPS: { sampleFps: 29.97 }, sampleBudget: { sampleFps: 241 }, sampleInvalid: { sampleFps: NaN },
  nonDivisor: { sampleFps: 25 }, oversampling: { sampleFps: 240 },
}))('refuses an unsupported clock before allocating samples: %s', (_, change) => {
  expect(() => new SimulationClock({ durationMs: 1000, stepHz: 120, sampleFps: 30, ...change })).toThrow(RangeError)
})

for (const [stepHz, sampleFps] of [[120,24],[60,30],[240,60],[48,12],[30,30]]) {
  describe('Bake ' + stepHz + ' Hz → ' + sampleFps + ' fps', () => {
    for (const outcome of ['completed','cancelled','stale','failed','disposed','replaced']) {
      it('transfers only a reviewed result and releases once when ' + outcome, async () => {
        const service = new BakeService(), lifetime = new AbortController()
        const clock = new SimulationClock({ durationMs: 1000, stepHz, sampleFps })
        const samples = clock.sampleTimesMs()
        const release = vi.fn((data: Float64Array) => { data.fill(-1) })
        let current = true
        const applied: Float64Array[] = []
        const job = service.createJob({
          kind: 'clock', label: 'Schedule', source: { kind: 'clock', ownerId: 'scene', revision: 1 },
          isSourceCurrent: () => current, documentSignal: lifetime.signal,
          prepare: () => samples, discardPreview: release,
        })
        try {
          await job.start()
          expect(job.getSnapshot().status).toBe('preview-ready')
          if (outcome === 'stale') current = false
          if (outcome === 'replaced') lifetime.abort()
          if (outcome === 'disposed') job.dispose()
          if (outcome === 'cancelled') job.cancel()
          const apply = job.commit(data => {
            if (outcome === 'failed') throw Error('publication failed')
            applied.push(data.slice())
          })
          if (outcome === 'completed') {
            await apply
            expect(applied[0]).toHaveLength(sampleFps + 1)
            expect(applied[0][sampleFps]).toBe(1000)
          } else await expect(apply).rejects.toThrow()
          expect(applied).toHaveLength(outcome === 'completed' ? 1 : 0)
          if (outcome !== 'disposed' && outcome !== 'replaced') expect(job.getSnapshot().status).toBe(outcome)
          expect(job.getSnapshot().preview).toBeUndefined()
          expect(samples[0]).toBe(-1)
        } finally { service.dispose() }
        expect(release).toHaveBeenCalledTimes(1)
      })
    }
  })
}
