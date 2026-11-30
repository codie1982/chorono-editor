import { describe, expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '@/lib/defaults'
import { ResourceBudget } from '@/lib/resources/budget'
import { ParticleBakeAdapter, createParticleBakeRecipe } from './ParticleBakeAdapter'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import { ParticlePlaybackCodec } from '../playback/ParticlePlaybackCodec'
import { makeApplyParticleBakeCmd, makeClearParticleBakeCmd } from '@/lib/editor/commands-particle-bake'

/** Small real scene: 10 births/s, no force, exact 0..6 inclusive ticks at 60 Hz. */
function fixture() {
  const base = createParticleSimulation('bake-fixture')
  const source = { ...base, settings: { ...base.settings, durationSeconds: 1, maxParticles: 64, maxEventsPerTick: 128 },
    asset: { ...base.asset, parameters: { ...base.asset.parameters, gravity: { acceleration: [0, 0] as const } } } }
  const layer = withParticleSimulation(newParticleEmitterLayer(), source)
  return { ...emptyScene(), layers: [layer] }
}

describe('particle bake and portable playback', () => {
  it('roundtrips exact full frames and IDs without a running solver; detects corrupted bytes', async () => {
    const scene = fixture(), budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
    const recipe = createParticleBakeRecipe(scene, scene.layers[0], 0, 6, 1024 * 1024)
    const preview = await new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
    const before = preview.clip.frame(6)!
    expect(before.particles).toHaveLength(1)
    expect(before.particles[0].birthTimeSeconds).toBeCloseTo(.1, 12)
    const codec = new ParticlePlaybackCodec(), encoded = preview.withEncodedBytes(bytes => bytes.slice(0))
    const reopened = await codec.decode(encoded)
    expect(reopened.frame(6)).toEqual(before)
    expect(reopened.frame(7)).toBeUndefined()
    const returned = reopened.frame(6)!
    Object.assign(returned.particles[0].position, { 0: -999 })
    expect(reopened.frame(6)).toEqual(before)
    new Uint8Array(encoded)[encoded.byteLength - 1] ^= 1
    await expect(codec.decode(encoded)).rejects.toThrow(/integrity/)
    preview.release(); expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('applies one generation, rejects stale competing candidates and restores source/binding with Undo', async () => {
    const scene = fixture(), original = JSON.stringify(scene), budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
    const recipe = createParticleBakeRecipe(scene, scene.layers[0], 0, 6, 1024 * 1024)
    const preview = await new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
    expect(JSON.stringify(scene)).toBe(original)
    const apply = makeApplyParticleBakeCmd(recipe, { id: 'clip', name: 'clip.chptcl', type: 'particlePlayback', url: 'data:test' }, 'generation-1')
    const applied = apply.execute(scene)
    expect(applied.layers[0].particleEmitter?.playback?.generationId).toBe('generation-1')
    expect(applied.layers[0].particleEmitter?.simulation).toEqual(scene.layers[0].particleEmitter?.simulation)
    const competing = makeApplyParticleBakeCmd(recipe, { id: 'old', name: 'old', type: 'particlePlayback', url: 'data:test' }, 'generation-2')
    expect(() => competing.execute(applied)).toThrow(/generation changed/)
    const clear = makeClearParticleBakeCmd(scene.layers[0].id), cleared = clear.execute(applied)
    expect(cleared.layers[0].particleEmitter?.playback).toBeUndefined()
    expect(clear.undo(cleared)).toEqual(applied)
    expect(apply.undo(applied)).toEqual(scene)
    preview.release(); expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('refuses cancellation and undersized peak budgets without publishing a partial result', async () => {
    const scene = fixture(), recipe = createParticleBakeRecipe(scene, scene.layers[0], 0, 6, 1024 * 1024)
    const abort = new AbortController(); abort.abort()
    const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
    await expect(new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: abort.signal, reportProgress: () => {} })).rejects.toThrow(/cancelled/)
    expect(budget.getSnapshot().chargedBytes).toBe(0)
    const tiny = new ResourceBudget({ maxBytes: 100000 })
    await expect(new ParticleBakeAdapter(scene, tiny).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })).rejects.toThrow(/admission/)
    expect(tiny.getSnapshot().chargedBytes).toBe(0)
  })
})

it('retains candidate bytes until an asynchronous view pin actually leaves after discard', async () => {
  const scene = fixture(), budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
  const recipe = createParticleBakeRecipe(scene, scene.layers[0], 0, 6, 1024 * 1024)
  const preview = await new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  const view = preview.retainClip()
  preview.release()
  expect(() => preview.clip).toThrow(/released/)
  expect(view.value.frame(6)?.tick).toBe(6)
  expect(budget.getSnapshot().chargedBytes).toBeGreaterThan(0)
  view.release(); view.release()
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})
