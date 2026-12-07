import { expect, it } from 'vitest'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'
import { particle2DFixture } from '../__tests__/particle2DFixture'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { openParticleGeometryMeasurement } from './ParticleGeometryMeasurement'

it('measures exactly the selected live tick and distinguishes its earlier swept hit', async () => {
  const scene = particle2DFixture(), layer = scene.layers[1]
  const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  try {
    const frame = await session.prepareFrame(scene, layer, 500), particle = frame.particles.find(row => row.particleId === '501')!
    const probe = await openParticleGeometryMeasurement(scene, layer.id, frame.identity, { kind: 'collider', id: 'wall' }, false, budget)
    try {
      const result = probe.measure(particle, frame.timeSeconds)
      expect(result.centerDistanceMeters).toBeCloseTo(.151, 7)
      expect(result.clearanceMeters).toBeCloseTo(.051, 7)
      expect(result.nearestPoint).toEqual([1, 1])
      expect(result.intersects).toBe(false)
      expect(particle.position[0]).toBeCloseTo(.849, 7)
      expect(particle.velocity[0]).toBe(-1)
      const hit = frame.hits.find(row => row.particleId === '501')!
      expect(hit.timeSeconds).toBeCloseTo(.45, 7)
      expect(hit.normal).toEqual([-1, 0])
    } finally { probe.release() }
    expect(session.frame(layer.id)?.snapshotId).toBe(frame.snapshotId)
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('uses actual query-only objects with nonaligned animation, without changing the solver provenance', async () => {
  const original = particle2DFixture(1), [wall, layer] = original.layers
  const object = { ...wall, id: 'animated-probe' }
  const scene: ChronoScene = { ...original, layers: [...original.layers, object], timelines: [{
    id: 'translating-probe', durationMs: 1000, autoplay: true, loop: false,
    tracks: [{ target: 'layers.animated-probe.transform.x', keyframes: [
      { id: '1', timeMs: 250, value: 100, easing: { type: 'linear' } },
      { id: '2', timeMs: 750, value: 80, easing: { type: 'linear' } },
    ] }],
  }] }
  const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  try {
    const frame = await session.prepareFrame(scene, layer, 500)
    const probe = await openParticleGeometryMeasurement(scene, layer.id, frame.identity, { kind: 'layer', id: object.id }, false, budget)
    try {
      const result = probe.measure(frame.particles[0], frame.timeSeconds)
      expect(result.centerDistanceMeters).toBeCloseTo(.051, 7)
      expect(result.clearanceMeters).toBeCloseTo(-.049, 7)
      expect(result.intersects).toBe(true)
      expect(frame.hits.every(hit => hit.targetObjectId !== object.id)).toBe(true)
    } finally { probe.release() }
    await expect(openParticleGeometryMeasurement(scene, layer.id, frame.identity, { kind: 'layer', id: object.id }, true, budget))
      .rejects.toThrow(/live view/)
    const unchanged = await session.prepareFrame(original, layer, 500)
    expect(unchanged.snapshotId).toBe(frame.snapshotId)
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('uses shared helper geometry and authored thickness while refusing unrelated historical geometry revisions', async () => {
  const original = particle2DFixture(1), [wall, emitter] = original.layers
  const cfg = emitter.particleEmitter!, source = cfg.simulation!
  const layer = { ...emitter, particleEmitter: { ...cfg, simulation: { ...source, colliders: [...source.colliders, {
    id: 'ground-binding', objectId: 'ground-helper', sourceKind: 'helper' as const, profile: 'solid2d' as const, enabled: true, thicknessMeters: .05,
  }] } } }
  const scene: ChronoScene = { ...original, layers: [wall, layer], editorGuides: { version: 1, guides: [], helpers: [
    { id: 'ground-helper', kind: 'ground', points: [{ x: 200, y: 0 }, { x: 250, y: 220 }] },
  ] } }
  const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  try {
    const frame = await session.prepareFrame(scene, layer, 500), target = { kind: 'collider', id: 'ground-binding' } as const
    const probe = await openParticleGeometryMeasurement(scene, layer.id, frame.identity, target, true, budget)
    try {
      const result = probe.measure(frame.particles[0], frame.timeSeconds)
      expect(result.centerDistanceMeters).toBeCloseTo(1.151, 7)
      expect(result.clearanceMeters).toBeCloseTo(1.026, 7)
      expect(result.nearestPoint).toEqual([2, 1])
    } finally { probe.release() }
    const changed: ChronoScene = { ...scene, editorGuides: { ...scene.editorGuides!, helpers: [
      { id: 'ground-helper', kind: 'ground', points: [{ x: 225, y: 0 }, { x: 250, y: 220 }] },
    ] } }
    await expect(openParticleGeometryMeasurement(changed, layer.id, frame.identity, target, true, budget)).rejects.toThrow(/scene has changed/)
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})
