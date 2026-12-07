import { describe, expect, it } from 'vitest'
import { SimulationClock } from '@/lib/simulation/SimulationClock'
import type { PhysicsBackend } from '@/lib/physics/PhysicsBackend'
import { RigidBodySimulationRunner } from '../rigid/RigidBodySimulationRunner'
import { rigidAppliedFractureScheduleFixture, rigidBakeFixture } from './RigidBodyBakeFixture'

describe('RigidBodySimulationRunner', () => {
  it('captures sorted, fixed-tick Matter contact events with detached pose buffers', async () => {
    const { recipe } = rigidBakeFixture()
    const result = await new RigidBodySimulationRunner({ yieldEveryTicks: 32 }).simulate(recipe, {
      signal: new AbortController().signal,
      reportProgress: () => {},
    })
    const contacts = result.events.filter(event => event.kind === 'contact-start')
    const clock = new SimulationClock(recipe)

    expect(result.execution).toBe('inline')
    expect(result.sampleTimesMs).toHaveLength(clock.sampleCount)
    expect(result.poses).toHaveLength(clock.sampleCount * recipe.bodies.length * 3)
    expect(contacts.length).toBeGreaterThan(0)
    contacts.forEach(event => {
      expect(event.timeMs).toBeCloseTo(clock.timeMsForTick(event.tick), 7)
      expect(event.bodyIds).toEqual([...event.bodyIds].sort())
      expect(event.bodyIds).toEqual(['rigid:box', 'rigid:floor'])
    })
  })

  it('records exact post-step fracture and bond-break poses once per off-grid tick for applied geometry', async () => {
    const { recipe, events } = rigidAppliedFractureScheduleFixture()
    const bodyCount = recipe.bodies.length
    const stride = bodyCount * 3
    let tick = 0
    const backend: PhysicsBackend = {
      id: recipe.solverId, version: recipe.solverVersion,
      initialize: () => { tick = 0 },
      step: () => { tick++ },
      readPose: bodyId => ({
        centerX: tick * tick + 100 * recipe.bodies.findIndex(body => body.bodyId === bodyId),
        centerY: -tick, angleDeg: tick / 2,
      }),
      drainEvents: () => events.filter(event => event.tick === tick),
      dispose: () => {},
    }
    const runner = new RigidBodySimulationRunner({ backendFactory: () => backend })
    const context = { signal: new AbortController().signal, reportProgress: () => {} }
    const result = await runner.simulate(recipe, context)
    expect(Array.from(result.sampleTimesMs)).toEqual([0, 20, 50, 70, 100])
    expect(result.poses.length).toBe(5 * stride)
    expect(Array.from(result.poses.slice(stride, stride + 3))).toEqual([4, -2, 1])
    expect(Array.from(result.poses.slice(3 * stride, 3 * stride + 3))).toEqual([49, -7, 3.5])
    expect(result.events).toEqual(events)

    const old = await runner.simulate({ ...recipe, appliedFracture: undefined }, context)
    expect(Array.from(old.sampleTimesMs)).toEqual([0, 50, 100])
    expect(old.poses.length).toBe(3 * stride)
  })
})
