import { expect, it } from 'vitest'
import { particle2DFixture } from '../__tests__/particle2DFixture'
import { ParticleBakeAdapter, createParticleBakeRecipe } from '../bake/ParticleBakeAdapter'
import { ResourceBudget } from '@/lib/resources/budget'
import { makeApplyParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { ParticlePlaybackAssetService, particlePlaybackAssetService } from './ParticlePlaybackAssetService'

it('loads accepted exact channels with the solver disconnected and releases independent clip pins', async () => {
  const scene = particle2DFixture(1), emitter = scene.layers[1], budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
  const recipe = createParticleBakeRecipe(scene, emitter, 0, 6, 1024 * 1024)
  const preview = await new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  const url = preview.withEncodedBytes(bytes => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`)
  const applied = makeApplyParticleBakeCmd(recipe, { id: 'accepted', name: 'clip', type: 'particlePlayback', url }, 'gen1').execute(scene)
  const layer = applied.layers[1]
  layer.particleEmitter = { ...layer.particleEmitter!, simulation: { ...layer.particleEmitter!.simulation!, asset: { ...layer.particleEmitter!.simulation!.asset,
    topology: { version: 1, spatialMode: 'plane2d', nodes: [], links: [] }, parameters: {}, positions: {} } } }
  const session = new ParticleSimulationSession(budget)
  try {
    const frame = await session.prepareFrame(applied, layer, 500)
    expect(frame.particles[0].position[0]).toBeCloseTo(.849, 7)
    expect(session.getStatus(layer.id)).toMatchObject({ state: 'ready', stale: true, playback: true })
    const held = await session.prepareFrame(applied, layer, 599)
    expect(held.tick).toBe(5)
    let updates = 0
    const unsubscribe = session.subscribe(() => { updates++ })
    session.request(applied, layer, 600)
    expect(session.frame(layer.id)?.tick).toBe(6)
    expect(updates).toBe(1)
    session.request(applied, layer, 699)
    expect(updates).toBe(1)
    unsubscribe()
    await expect(session.prepareFrame(applied, layer, 700)).rejects.toThrow(/outside the recorded interval/)
  } finally { session.dispose(); preview.release(); particlePlaybackAssetService.clearIdle() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('releases the bounded input even when peak decode admission is refused', async () => {
  const budget = new ResourceBudget({ maxBytes: 100000 }), service = new ParticlePlaybackAssetService({ budget, maxBytes: 10 })
  await expect(service.acquire({ id: 'bad', name: 'bad', type: 'particlePlayback', url: 'data:application/octet-stream;base64,AA==' })).rejects.toThrow(/budget/)
  service.dispose()
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('preserves the maximum uint64 decimal identity without a JS Number conversion', async () => {
  const { measurementFrame } = await import('../__tests__/measurementFrame')
  const { ParticlePlaybackClip } = await import('./ParticlePlaybackClip')
  const { ParticlePlaybackCodec } = await import('./ParticlePlaybackCodec')
  const frame = measurementFrame(0, 1), id = '18446744073709551615'
  const exact = { ...frame, particles: [{ ...frame.particles[0], particleId: id }] }
  const clip = new ParticlePlaybackClip({ version: 1, kind: 'particle-playback', completion: 'complete', interpolation: 'previous-tick-hold', identity: exact.identity,
    firstTick: 0, dependencyHash: 'uint64-fixture', frames: [exact] })
  const codec = new ParticlePlaybackCodec(), loaded = await codec.decode(await codec.encode(clip))
  expect(loaded.frame(0)?.particles[0].particleId).toBe(id)
})
