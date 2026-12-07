import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { ParticleBakeAdapter } from '@/lib/particles/bake/ParticleBakeAdapter'
import { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { particlePlaybackAssetService } from '@/lib/particles/playback/ParticlePlaybackAssetService'
import { ResourceBudget } from '@/lib/resources/budget'
import type { Asset } from '@/lib/types'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { modelDefaults, validateModel } from '../source/modelDefaults'
import type { ModelInventory } from '../content/types'
import { addPrimitive, updatePrimitive } from '../modeling/poly/primitiveSource'
import { addModelParticleSource, changeModelEmitterSource, changeModelParticleSystem, editModelParticleSystemGraph, modelEmitterPlacement, moveModelEmitter } from './modelEmitterSource'
import { addModelParticleDemo } from './modelParticleDemo'
import { applyModelParticleBake, clearModelParticleBake, createModelParticleBake, isModelParticleBakeCurrent } from './modelParticleBake'
import { modelParticlePlaybackAssetIds, modelSimulationScene } from './modelSimulation'

const inventory: ModelInventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }

/** Sphere sweep fixture with a real native face source, placed one metre above the floor after binding. */
function boundBounce() {
  const initial = addModelParticleDemo(modelDefaults('asset'), inventory, 'demo')
  const floor = initial.modeling!.objects[0]
  const burst = changeModelParticleSystem(initial, 'demo', system => {
    const source = system.source, asset = source.asset
    return { ...system, source: { ...source, settings: { ...source.settings, stepHz: 10, durationSeconds: 1 },
      asset: { ...asset, topology: { ...asset.topology, nodes: asset.topology.nodes.map(node => node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node) },
        parameters: { ...asset.parameters, emit: { count: 1 }, initialize: { velocity: [0, -2, 0], radiusMeters: .1, lifetimeSeconds: 2 },
          gravity: { acceleration: [0, 0, 0] } } } } }
  })
  const bound = changeModelEmitterSource(burst, 'demo', 'emit', { kind: 'surface', objectId: floor.id, faceId: 'f4' })
  return moveModelEmitter(bound, 'demo', 'emit', [0, 1, 0])
}

it('bakes native surface births and exact collisions into the same 3D state read after reopening', async () => {
  const base = emptyScene(), model = boundBounce(), owner = 'project-model'
  const target = createModelParticleBake(base, model, owner, 'demo', 4, 6, 1024 ** 2)
  const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
  const live = new ParticleSimulationSession(budget), loaded = new ParticleSimulationSession(budget)
  const candidate = await new ParticleBakeAdapter(target.scene, budget, target.emission).prepare(target.recipe,
    { signal: new AbortController().signal, reportProgress: () => {} })
  try {
    const exact = await live.prepareFrame(target.scene, target.layer, 500, undefined, target.emission)
    expect(exact.hits[0]).toMatchObject({ tick: 5, targetObjectId: 'project-model__floor_demo' })
    expect(exact.hits[0].timeSeconds).toBeCloseTo(.45, 8)
    expect(exact.particles[0].velocity[1]).toBeCloseTo(1.3, 8)
    expect(candidate.clip.frame(5)).toEqual(exact)
    expect(candidate.clip.frame(6)?.particles.filter(particle => particle.parentParticleId)).toHaveLength(3)
    const url = candidate.withEncodedBytes(bytes => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`)
    const asset: Asset = { id: 'baked-clip', name: 'Baked 3D particles', type: 'particlePlayback', url }
    const applied = applyModelParticleBake(model, 'demo', target.recipe, asset.id, 'generation-1')
    expect(isModelParticleBakeCurrent(base, applied, owner, 'demo', target.recipe)).toBe(false)
    expect(() => applyModelParticleBake(applied, 'demo', target.recipe, asset.id, 'competing-generation')).toThrow(/generation has changed/)
    expect(modelParticlePlaybackAssetIds(applied)).toEqual([asset.id])
    expect(modelParticlePlaybackAssetIds(clearModelParticleBake(applied, 'demo'))).toEqual([])

    const reopened = JSON.parse(JSON.stringify(applied)) as typeof applied
    validateModel(reopened)
    const project = { ...base, assets: [asset] }
    expect(project.layers).toEqual([])
    const scene = modelSimulationScene(project, reopened, owner)
    const system = reopened.simulation!.systems[0], layer = scene.layers[0]
    const frame = await loaded.prepareFrame(scene, layer, 599, undefined, modelEmitterPlacement(reopened, system))
    expect(frame).toEqual(exact)
    expect(loaded.getStatus(layer.id)).toMatchObject({ state: 'ready', stale: false, playback: true })
    await expect(loaded.prepareFrame(scene, layer, 399, undefined, modelEmitterPlacement(reopened, system))).rejects.toThrow(/recorded interval/)
    expect(modelParticlePlaybackAssetIds(reopened)).toEqual([asset.id])
  } finally {
    live.dispose(); loaded.dispose(); candidate.release(); particlePlaybackAssetService.clearIdle()
  }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})

it('keeps presentation-only edits current and invalidates native emitter motion', () => {
  const scene = emptyScene(), model = boundBounce(), owner = 'project-model'
  const { recipe } = createModelParticleBake(scene, model, owner, 'demo')
  const authored = (move: boolean) => ({ ...model, modeling: { ...model.modeling!, objects: model.modeling!.objects.map(object => ({
    ...object, name: 'Renamed floor', visible: false, position: { ...object.position, y: object.position.y + (move ? 1 : 0) },
  })) } })
  expect(isModelParticleBakeCurrent(scene, authored(false), owner, 'demo', recipe)).toBe(true)
  expect(isModelParticleBakeCurrent(scene, authored(true), owner, 'demo', recipe)).toBe(false)
  expect(isModelParticleBakeCurrent(scene, model, 'other-model', 'demo', recipe)).toBe(false)
})

it('feeds separate native pivot sources to one initializer, live playback and the portable Bake', async () => {
  const base = emptyScene(), owner = 'project-model', initial = createParticleSimulation('multi', 'world3d')
  const model = addPrimitive(addPrimitive(modelDefaults('asset'), inventory, 'box', 'first'), inventory, 'box', 'second')
  const placed = updatePrimitive(updatePrimitive(model, 'first', object => ({
    ...object, position: { x: -2, y: 1, z: 3 },
  })), 'second', object => ({ ...object, position: { x: 4, y: 2, z: 5 } }))
  const started = { ...initial, settings: { ...initial.settings, stepHz: 10, durationSeconds: 1 },
    asset: { ...initial.asset, parameters: { ...initial.asset.parameters, initialize: {
      velocity: [0, 0, 0] as const, velocityJitter: [0, 0, 0] as const, lifetimeSeconds: 2,
    }, gravity: { acceleration: [0, 0, 0] as const } } } }
  const single = { ...placed, simulation: { version: 1 as const, systems: [{ id: 'multi', name: 'Two sources', source: started }] } }
  const first = changeModelEmitterSource(single, 'multi', 'emit', { kind: 'object', objectId: 'first' })
  const withBurst = changeModelParticleSystem(first, 'multi', system => editModelParticleSystemGraph(
    addModelParticleSource(system, { id: 'burst', kind: 'source.emitBurst' }, { x: 150, y: 190 }),
    { kind: 'parameters', nodeId: 'burst', patch: { count: 2 } }))
  const both = changeModelEmitterSource(withBurst, 'multi', 'burst', { kind: 'object', objectId: 'second' })
  const portable = JSON.parse(JSON.stringify(both)) as typeof both
  validateModel(portable)
  const system = portable.simulation!.systems[0]
  expect(system.emitterBindings).toEqual({ emit: { kind: 'object', objectId: 'first' }, burst: { kind: 'object', objectId: 'second' } })
  expect(system.source.asset.topology.links).toContainEqual({ from: { node: 'emit', port: 'particles' }, to: { node: 'burst', port: 'particles' } })
  expect(system.source.asset.topology.links).toContainEqual({ from: { node: 'burst', port: 'particles' }, to: { node: 'initialize', port: 'particles' } })

  const target = createModelParticleBake(base, portable, owner, 'multi', 0, 1, 1024 ** 2)
  const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), live = new ParticleSimulationSession(budget)
  const candidate = await new ParticleBakeAdapter(target.scene, budget, target.emission).prepare(target.recipe,
    { signal: new AbortController().signal, reportProgress: () => {} })
  try {
    const start = await live.prepareFrame(target.scene, target.layer, 0, undefined, target.emission)
    const exact = await live.prepareFrame(target.scene, target.layer, 100, undefined, target.emission)
    // At 10 Hz, 10/s yields one rate particle at 0.1 s. The burst at 0 s has two births.
    expect(exact.particles.map(p => p.position)).toEqual([[4, 2, 5], [4, 2, 5], [-2, 1, 3]])
    expect(new Set(exact.particles.map(p => p.particleId)).size).toBe(3)
    expect([...start.events, ...exact.events].filter(event => event.type === 'birth').map(event => [event.nodeId, event.timeSeconds]))
      .toEqual([['burst', 0], ['burst', 0], ['emit', .1]])
    expect(candidate.clip.frame(0)).toEqual(start)
    expect(candidate.clip.frame(1)).toEqual(exact)
    const moved = updatePrimitive(portable, 'second', object => ({ ...object, position: { ...object.position, x: 5 } }))
    expect(isModelParticleBakeCurrent(base, moved, owner, 'multi', target.recipe)).toBe(false)

    const removed = changeModelParticleSystem(portable, 'multi', item => editModelParticleSystemGraph(item, { kind: 'remove', ids: ['burst'] }))
    const remaining = createModelParticleBake(base, removed, owner, 'multi', 1, 1)
    expect(removed.simulation!.systems[0].emitterBindings).toEqual({ emit: { kind: 'object', objectId: 'first' } })
    const frame = await live.prepareFrame(remaining.scene, remaining.layer, 100, undefined, remaining.emission)
    expect(frame.particles.map(p => p.position)).toEqual([[-2, 1, 3]])
  } finally { live.dispose(); candidate.release() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
})
