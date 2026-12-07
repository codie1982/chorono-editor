import { describe, expect, it } from 'vitest'
import { ResourceBudget } from '@/lib/resources/budget/ResourceBudget'
import { spatialScale } from '@/lib/geometry/math/spatialVector'
import { createParticleSimulation } from './createParticleSimulation'
import { ParticleProgramCompiler } from './ParticleProgramCompiler'
import { ParticleSimulationRuntime } from './ParticleSimulationRuntime'
import { defaultParticleParameters } from './ParticleParameterSchema'
import type { ParticleSimulationEnvironment } from './ParticleRuntimeTypes'
import type { ParticleSimulationSource } from './ParticleSimulationSource'
import type { ParticleColliderMotion } from '../collision/ParticleCollider'

import { identityParticleEnvironment as environment } from '../__tests__/identityParticleEnvironment'

/** A one-particle burst with SI velocity, ten fixed steps and no hidden acceleration. */
function burst(): ParticleSimulationSource {
  const source = createParticleSimulation('fixture')
  return { ...source, settings: { ...source.settings, stepHz: 10, durationSeconds: 1, maxParticles: 64, maxEventsPerTick: 512 },
    asset: { ...source.asset, topology: { ...source.asset.topology, nodes: source.asset.topology.nodes.map(n => n.id === 'emit' ? { ...n, kind: 'source.emitBurst' } : n) },
      parameters: { ...source.asset.parameters, emit: { ...defaultParticleParameters('source.emitBurst', 2), count: 1 },
        initialize: { velocity: [2, 0], lifetimeSeconds: 1, radiusMeters: 0.1 }, gravity: { acceleration: [0, 0] } } } }
}

/** Add a real open-line collider, query/resolve chain and optional bounded hit spark. */
function collisionSource(secondary = false): ParticleSimulationSource {
  const source = burst(), topology = source.asset.topology
  const nodes = [...topology.nodes, { id: 'query', kind: 'solve.queryCollision' }, { id: 'resolve', kind: 'solve.resolveCollision' },
    ...(secondary ? [{ id: 'hits', kind: 'event.filter' }, { id: 'spark', kind: 'event.spawn' }] : [])]
  const links = [...topology.links.filter(l => l.to.node !== 'lifetime'),
    { from: { node: 'integrate', port: 'particles' }, to: { node: 'query', port: 'particles' } },
    { from: { node: 'integrate', port: 'particles' }, to: { node: 'resolve', port: 'particles' } },
    { from: { node: 'query', port: 'events' }, to: { node: 'resolve', port: 'events' } },
    { from: { node: 'resolve', port: 'particles' }, to: { node: 'lifetime', port: 'particles' } },
    ...(secondary ? [{ from: { node: 'query', port: 'events' }, to: { node: 'hits', port: 'events' } },
      { from: { node: 'hits', port: 'events' }, to: { node: 'spark', port: 'events' } }] : [])]
  return { ...source, colliders: [{ id: 'wall', objectId: 'wall-object', enabled: true, profile: 'outline2d', thicknessMeters: 0 }],
    asset: { ...source.asset, topology: { ...topology, nodes, links }, parameters: { ...source.asset.parameters,
      query: {}, resolve: { restitution: 0.5 }, ...(secondary ? { hits: { eventTypes: ['hit'] }, spark: { count: 1, velocity: [0, -1], maxDepth: 1 } } : {}) } } }
}

const wallGeometry = { kind: 'contours2d', solid: false, contours: [{ closed: false, points: [{ x: 1, y: -5 }, { x: 1, y: 5 }] }] } as const
const wall: ParticleColliderMotion = { id: 'wall', objectId: 'wall-object', thicknessMeters: 0, start: wallGeometry, end: wallGeometry }

describe('bounded fixed-step particle runtime', () => {
  it('keeps continuous births inside their fixed tick throughout the default ten-second profile', () => {
    const source = createParticleSimulation('default-rate'), runtime = new ParticleSimulationRuntime(
      new ParticleProgramCompiler().compile(source), environment(), new ResourceBudget({ maxBytes: 32 * 1024 ** 2 }))
    const births: number[] = []
    try {
      for (let tick = 1; tick <= 600; tick++) {
        const frame = runtime.step()
        for (const event of frame.events.filter(event => event.type === 'birth')) {
          expect(event.timeSeconds).toBeGreaterThanOrEqual((tick - 1) / 60)
          expect(event.timeSeconds).toBeLessThanOrEqual(tick / 60)
          births.push(event.timeSeconds)
        }
      }
      expect(births).toHaveLength(100)
      births.forEach((time, index) => expect(time).toBeCloseTo((index + 1) / 10, 12))
    } finally { runtime.dispose() }
  })

  it('births once, integrates SI velocity, emits exact death and releases resources', () => {
    const budget = new ResourceBudget({ maxBytes: 8 * 1024 ** 2 })
    const runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(burst()), environment(), budget)
    expect(runtime.getFrame().events.map(e => e.type)).toEqual(['birth'])
    expect(runtime.advanceToTick(5).particles[0].position).toEqual([1, 0])
    const end = runtime.advanceToTick(10)
    expect(end.particles[0].position[0]).toBeCloseTo(2, 12)
    expect(end.particles[0].alive).toBe(false)
    expect(end.events.find(e => e.type === 'death')?.timeSeconds).toBe(1)
    expect(() => runtime.advanceToTick(2)).toThrow(/forward/)
    runtime.dispose()
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('births a centered 10×10 grid at one time with stable row-major identities', () => {
    const source = burst()
    const grid: ParticleSimulationSource = { ...source, settings: { ...source.settings, maxParticles: 100 },
      asset: { ...source.asset, parameters: { ...source.asset.parameters,
        emit: { ...source.asset.parameters.emit, shape: 'grid', timeSeconds: .25, position: [3, 6],
          gridColumns: 10, gridRows: 10, gridSpacingX: .5, gridSpacingY: 1 },
        initialize: { ...source.asset.parameters.initialize, velocity: [0, 0] } } } }
    const program = new ParticleProgramCompiler().compile(grid)
    const runtime = new ParticleSimulationRuntime(program, { ...environment(),
      toWorld: (value, _time, point) => point ? [value[0] + 8, value[1] - 2] : value }, new ResourceBudget({ maxBytes: 8 * 1024 ** 2 }))
    try {
      expect(runtime.advanceToTick(2).particles).toHaveLength(0)
      const frame = runtime.step()
      const placements = new Map(frame.particles.map(particle => [particle.particleId, particle.position]))
      expect(placements.size).toBe(100)
      expect(new Set(Array.from(placements.values(), position => position.join(','))).size).toBe(100)
      expect(placements.get('1')).toEqual([8.75, -.5])
      expect(placements.get('2')).toEqual([9.25, -.5])
      expect(placements.get('10')).toEqual([13.25, -.5])
      expect(placements.get('11')).toEqual([8.75, .5])
      expect(placements.get('100')).toEqual([13.25, 8.5])
      expect(frame.events).toHaveLength(100)
      frame.events.forEach(event => expect([event.type, event.timeSeconds]).toEqual(['birth', .25]))
      const later = runtime.advanceToTick(10)
      expect(later.events).toHaveLength(0)
      expect(later.particles.map(particle => particle.position)).toEqual(frame.particles.map(particle => particle.position))
    } finally { runtime.dispose() }
  })

  it('matches independently expected contact time, normal, target and restitution', () => {
    const budget = new ResourceBudget({ maxBytes: 8 * 1024 ** 2 })
    const runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(collisionSource()), environment([wall]), budget)
    const frame = runtime.advanceToTick(5), hit = frame.hits[0]
    expect(hit.timeSeconds).toBeCloseTo(0.45, 8)
    expect(hit.toiSeconds).toBeCloseTo(0.05, 8)
    expect(hit.point).toEqual([1, 0]); expect(hit.normal).toEqual([-1, 0])
    expect(hit.targetObjectId).toBe('wall-object')
    expect(hit.incomingRelativeVelocity).toEqual([2, 0]); expect(hit.outgoingRelativeVelocity).toEqual([-1, 0])
    expect(hit.decision).toBe('bounce'); expect(hit.impulse.status).toBe('unavailable')
    expect(frame.particles[0].position[0]).toBeCloseTo(0.84899999, 7)
    expect(frame.particles[0].hitCount).toBe(1)
    runtime.dispose()
  })

  it('defers one secondary spark until the next tick and preserves its parent/event lineage', () => {
    const runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(collisionSource(true)), environment([wall]), new ResourceBudget({ maxBytes: 8 * 1024 ** 2 }))
    const impact = runtime.advanceToTick(5)
    expect(impact.particles).toHaveLength(1)
    const next = runtime.step(), child = next.particles.find(p => p.parentParticleId === '1')!
    expect(child.particleId).toBe('2'); expect(child.spawnDepth).toBe(1)
    expect(child.birthTimeSeconds).toBe(0.5); expect(child.velocity).toEqual([0, -1])
    expect(next.events.find(e => e.particleId === '2' && e.type === 'birth')?.sourceEventId).toBe(impact.hits[0].eventId)
    expect(child.position[1]).toBeCloseTo(-.1, 12)
    const end = runtime.advanceToTick(10), deadChild = end.particles.find(particle => particle.particleId === '2')!
    expect(deadChild.alive).toBe(false); expect(deadChild.ageSeconds).toBe(.5)
    expect(end.events.find(event => event.particleId === '2' && event.type === 'death')?.timeSeconds).toBe(1)
    runtime.dispose()
  })

  it('preserves the last complete frame on capacity failure without silently dropping births', () => {
    const source = burst(), program = new ParticleProgramCompiler().compile({ ...source, settings: { ...source.settings, maxParticles: 1 },
      asset: { ...source.asset, topology: { ...source.asset.topology, nodes: source.asset.topology.nodes.map(n => n.id === 'emit' ? { ...n, kind: 'source.emitRate' } : n) },
        parameters: { ...source.asset.parameters, emit: { rate: 20 } } } })
    const runtime = new ParticleSimulationRuntime(program, environment(), new ResourceBudget({ maxBytes: 8 * 1024 ** 2 }))
    expect(() => runtime.step()).toThrow(/capacity/)
    expect(runtime.getFrame().tick).toBe(0)
    expect(() => runtime.step()).toThrow(/stopped/)
    runtime.dispose()
  })
})
