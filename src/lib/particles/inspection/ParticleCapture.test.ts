import { describe, expect, it } from 'vitest'
import { ResourceBudget } from '@/lib/resources/budget/ResourceBudget'
import { ParticleCapture, validateParticleMeasurementFrame, validParticleSerial } from './index'
import type { ParticleMeasurementFrame, ParticleMeasurement } from './index'

import { measurementFrame } from '../__tests__/measurementFrame'

describe('exact particle capture', () => {
  it('reads every ID, owns producer data, isolates returned data and releases its budget', () => {
    const budget = new ResourceBudget({ maxBytes: 4 * 1024 ** 2 })
    const source = measurementFrame(), capture = new ParticleCapture(source.identity, { startTick: 0, endTick: 1, maxBytes: 2 * 1024 ** 2, maxEvents: 100 }, budget)
    expect(capture.append(source)).toBe(true)
    Object.assign(source.particles[500].position, { 0: -1 })
    const found = capture.lookup(0, { systemInstanceId: 'emitter', generation: 2, particleId: '501' })
    expect(found.status).toBe('found')
    if (found.status !== 'found') throw new Error('Missing exact lookup')
    expect(found.particle.position).toEqual([500, 0])
    Object.assign(found.particle.position, { 0: -2 })
    expect(capture.frame(0)?.particles[500].position).toEqual([500, 0])
    expect(capture.lookup(0, { systemInstanceId: 'emitter', generation: 2, particleId: '999' }).status).toBe('not-present')
    expect(capture.lookup(0, { systemInstanceId: 'emitter', generation: 3, particleId: '1' }).status).toBe('not-recorded')
    expect(capture.lookup(2, { systemInstanceId: 'emitter', generation: 2, particleId: '1' }).status).toBe('not-recorded')
    expect(capture.append(measurementFrame(1))).toBe(true)
    expect(capture.getStatus().state).toBe('complete')
    expect(JSON.parse(capture.exportJson()).frames).toHaveLength(2)
    expect(capture.exportCsv().split('\r\n')).toHaveLength(1004)
    expect(budget.getSnapshot().chargedBytes).toBeGreaterThan(0)
    capture.dispose(); capture.dispose()
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('stops before a whole tick on byte/event/memory refusal without pretending completion', () => {
    for (const mode of ['bytes', 'events', 'memory']) {
      const budget = new ResourceBudget({ maxBytes: mode === 'memory' ? 256 : 1_000_000 })
      const zero = measurementFrame(0, 1)
      const capture = new ParticleCapture(zero.identity, { startTick: 0, endTick: 2, maxBytes: mode === 'bytes' ? 1 : 100000,
        maxEvents: mode === 'events' ? 0 : 100 }, budget)
      const frame = mode === 'events' ? { ...zero, events: [{ id: 'birth-1', type: 'birth' as const, particleId: '1', parentParticleId: null,
        sourceEventId: null, nodeId: 'emit', tick: 0, substep: 0, timeSeconds: 0, colliderId: null, reason: null }] } : zero
      expect(capture.append(frame)).toBe(false)
      expect(capture.getStatus()).toMatchObject({ state: 'budget-stopped', lastCompleteTick: null, missingFromTick: 0, bytes: 0 })
      expect(capture.frame(0)).toBeUndefined()
      expect(JSON.parse(capture.exportJson()).status.state).toBe('budget-stopped')
      capture.dispose()
    }
  })

  it('rejects skipped ticks and source/generation changes without changing completed ticks', () => {
    const frame = measurementFrame(0, 1), budget = new ResourceBudget({ maxBytes: 100000 })
    const capture = new ParticleCapture(frame.identity, { startTick: 0, endTick: 2, maxBytes: 50000, maxEvents: 100 }, budget)
    capture.append(frame)
    expect(capture.nextRequiredTick()).toBe(1)
    expect(() => capture.append(measurementFrame(2, 1))).toThrow(/contiguous/)
    const next = measurementFrame(1, 1)
    expect(() => capture.append({ ...next, identity: { ...next.identity, sourceHash: 'other' } })).toThrow(/identity mismatch/)
    expect(capture.getStatus().lastCompleteTick).toBe(0)
    capture.dispose()
  })

  it('keeps the start of a future capture window before its first full frame', () => {
    const frame = measurementFrame(0, 1), capture = new ParticleCapture(frame.identity,
      { startTick: 2, endTick: 3, maxBytes: 50000, maxEvents: 100 }, new ResourceBudget({ maxBytes: 100000 }))
    capture.append(frame)
    expect(capture.nextRequiredTick()).toBe(2)
    capture.append(measurementFrame(2, 1))
    expect(capture.nextRequiredTick()).toBe(3)
    capture.dispose()
  })

  it('validates dimensionality, finite values, duplicates, time and canonical uint64 IDs', () => {
    expect(validParticleSerial('18446744073709551615')).toBe(true)
    for (const serial of ['18446744073709551616', '01', '0', '-1', '1.0']) expect(validParticleSerial(serial)).toBe(false)
    for (const patch of [{ position: [1, 2, 3] }, { velocity: [NaN, 0] }, { particleId: '01' }, { generation: 9 }]) {
      const frame = measurementFrame(0, 1)
      expect(() => validateParticleMeasurementFrame({ ...frame, particles: [{ ...frame.particles[0], ...patch }] })).toThrow()
    }
    const frame = measurementFrame(0, 1)
    expect(() => validateParticleMeasurementFrame({ ...frame, particles: [frame.particles[0], frame.particles[0]] })).toThrow()
    expect(() => validateParticleMeasurementFrame({ ...frame, timeSeconds: 2 })).toThrow()
  })
})
