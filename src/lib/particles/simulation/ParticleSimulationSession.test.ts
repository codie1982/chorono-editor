import { expect, it } from 'vitest'
import { ResourceBudget } from '@/lib/resources/budget'
import { particle2DFixture } from '../__tests__/particle2DFixture'
import { ParticleSimulationSession } from './ParticleSimulationSession'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'

it('keeps source layout/selection deterministic, separates recorded seek from live queries and releases document resources', async () => {
  const scene = particle2DFixture(1), layer = scene.layers[1], budget = new ResourceBudget({ maxBytes: 192 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  try {
    const first = await session.prepareFrame(scene, layer, 0)
    session.beginCapture(layer.id, { startTick: 0, endTick: 6, maxBytes: 1024 * 1024, maxEvents: 1000 })
    await session.prepareFrame(scene, layer, 600)
    session.showCaptureTick(layer.id, 5)
    expect(session.request(scene, layer, 800)?.tick).toBe(5)
    expect(session.getStatus(layer.id).recorded).toBe(true)
    expect((await session.prepareFrame(scene, layer, 800)).tick).toBe(8)
    expect(session.frame(layer.id)?.tick).toBe(5)
    expect(() => session.showCaptureTick(layer.id, 7)).toThrow(/not recorded/)
    expect(session.frame(layer.id)?.tick).toBe(5)
    session.showCaptureTick(layer.id, null)
    session.select(layer.id, '1')
    const source = layer.particleEmitter!.simulation!
    const moved = { ...layer, particleEmitter: { ...layer.particleEmitter!, simulation: { ...source, asset: { ...source.asset, positions: { ...source.asset.positions, emit: { x: 500, y: -200 } } } } } }
    const changed = { ...scene, layers: [scene.layers[0], moved] }
    const frame = await session.prepareFrame(changed, moved, 800)
    expect(frame.identity.generation).toBe(first.identity.generation)
    expect(session.getStatus(layer.id).selectedParticleId).toBe('1')
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('yields long fixed-step seeks and cancels old document/source preparation safely', async () => {
  const scene = particle2DFixture(1), original = scene.layers[1], source = original.particleEmitter!.simulation!
  const layer = { ...original, particleEmitter: { ...original.particleEmitter!, simulation: { ...source, settings: { ...source.settings, durationSeconds: 10 } } } }
  const changed = { ...scene, layers: [scene.layers[0], layer] }, budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  try {
    const frame = await session.prepareFrame(changed, layer, 10000)
    expect(frame.tick).toBe(100)
    session.reset(layer.id)
    const pending = session.prepareFrame(changed, layer, 10000)
    session.dispose()
    await expect(pending).rejects.toThrow(/changed|cancelled/)
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('gives a thin occurrence its own runtime identity while sharing editable graph source', async () => {
  const scene = particle2DFixture(1), master = scene.layers[1]
  const instance = { ...master, id: 'instance', particleEmitter: undefined, instanceOf: master.id, transform: { ...master.transform, x: -100 } }
  const full = { ...scene, layers: [...scene.layers, instance] }, resolved = resolveInstanceLayer(instance, full.layers)!, budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  try {
    const a = await session.prepareFrame(full, master, 0), b = await session.prepareFrame(full, resolved, 0)
    expect(a.identity.systemInstanceId).not.toBe(b.identity.systemInstanceId)
    expect(a.particles[0].position[0] - b.particles[0].position[0]).toBe(1)
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('keeps a selected terminal row inside its exact generation, including capture and rewind', async () => {
  const before = particle2DFixture(), original = before.layers[1], cfg = original.particleEmitter!, source = cfg.simulation!
  const layer = { ...original, startMs: 100, particleEmitter: { ...cfg, simulation: { ...source, settings: { ...source.settings, durationSeconds: 1.5 } } } }
  const scene = { ...before, layers: [before.layers[0], layer] }, budget = new ResourceBudget({ maxBytes: 192 * 1024 ** 2 })
  const session = new ParticleSimulationSession(budget)
  try {
    await session.prepareFrame(scene, layer, 100)
    session.beginCapture(layer.id, { startTick: 0, endTick: 12, maxBytes: 16 * 1024 * 1024, maxEvents: 10000 })
    await session.prepareFrame(scene, layer, 600)
    session.select(layer.id, '501')
    const after = await session.prepareFrame(scene, layer, 1300)
    expect(after.particles).toHaveLength(0)
    expect(session.selectedDeath(layer.id)).toMatchObject({ tick: 10, particle: { alive: false, deathTimeSeconds: 1 },
      event: { type: 'death', reason: 'lifetime' } })
    session.showCaptureTick(layer.id, 11)
    expect(session.selectedDeath(layer.id)?.tick).toBe(10)
    session.showCaptureTick(layer.id, 9)
    expect(session.selectedDeath(layer.id)).toBeUndefined()
    session.showCaptureTick(layer.id, null)
    const rewound = await session.prepareFrame(scene, layer, 1000)
    expect(rewound.particles[0].alive).toBe(true)
    expect(session.selectedDeath(layer.id)).toBeUndefined()
    session.reset(layer.id)
    const restarted = await session.prepareFrame(scene, layer, 100)
    expect(restarted.identity.generation).not.toBe(after.identity.generation)
    expect(session.getStatus(layer.id).selectedParticleId).toBeUndefined()
    session.showCaptureTick(layer.id, 11)
    expect(session.getStatus(layer.id).selectedParticleId).toBe('501')
    expect(session.selectedDeath(layer.id)?.particle.generation).toBe(after.identity.generation)
  } finally { session.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})
