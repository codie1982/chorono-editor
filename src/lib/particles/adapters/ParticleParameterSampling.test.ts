import { describe, expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '@/lib/defaults'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene, Timeline, Track } from '@/lib/types'
import { prepareRenderFrame } from '@/lib/render/prepareRenderFrame'
import { makeApplyParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { ParticleBakeAdapter, createParticleBakeRecipe, isParticleBakeCurrent } from '../bake/ParticleBakeAdapter'
import { ParticlePlaybackCodec } from '../playback/ParticlePlaybackCodec'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'
import { particleParameterChannel, particleParameterPath } from '../simulation/ParticleParameterChannels'
import { assertParticleSceneSources } from '../simulation/ParticleSceneValidation'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { particleEmissionInputs } from './ParticleRecordedSources'
import { particleSceneDependencyHash } from './ParticleSceneDependencies'

const layerId = 'keyed-emitter'
const rate = particleParameterPath('emit', 'rate')
const gravityX = particleParameterPath('gravity', 'acceleration', 0)
const minimum = particleParameterPath('initialize', 'lifetimeMinSeconds')
const maximum = particleParameterPath('initialize', 'lifetimeMaxSeconds')
const size = 'particleEmitter.particle.size.min'
const opacity = 'opacity'

function track(path: string, first: number, second: number, easing: 'hold' | 'linear' = 'hold'): Track {
  return { target: 'layers.' + layerId + '.' + path, keyframes: [
    { id: path + '-first', timeMs: 100, value: first, easing: { type: easing } },
    { id: path + '-second', timeMs: 600, value: second, easing: { type: easing } },
  ] }
}

function lane(id: string, tracks: Timeline['tracks']): Timeline {
  return { id, durationMs: 2000, autoplay: true, loop: false, tracks }
}

function fixture(tracks: Track[] = [track(rate, 10, 20), track(gravityX, 2, 4)]): ChronoScene {
  const base = createParticleSimulation('timeline-simulation'), topology = base.asset.topology
  const source: ParticleSimulationSource = { ...base, settings: { ...base.settings, stepHz: 10, durationSeconds: 1,
    maxParticles: 64, maxEventsPerTick: 128 }, asset: { ...base.asset,
    topology: { ...topology, nodes: [...topology.nodes, { id: 'kickoff', kind: 'source.emitBurst' }],
      links: [...topology.links, { from: { node: 'kickoff', port: 'particles' }, to: { node: 'emit', port: 'particles' } }] },
    parameters: { ...base.asset.parameters, kickoff: { ...defaultParticleParameters('source.emitBurst', 2), count: 1 },
      gravity: { acceleration: [0, 0] } } } }
  const raw = newParticleEmitterLayer()
  const layer = withParticleSimulation({ ...raw, id: layerId, startMs: 100,
    transform: { ...raw.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 } }, source)
  return { ...emptyScene(), layers: [layer], timelines: [
    lane('earlier-visuals', [track(opacity, 0.2, 0.8, 'linear'), track(size, 2, 12, 'linear')]),
    lane('active-physics', tracks),
  ] }
}

describe('E4 fixed-step particle parameter timelines', () => {
  it('uses the second Timeline at exact left-endpoint ticks and keeps baked frames identical to live frames', async () => {
    const scene = fixture(), layer = scene.layers[0], budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
    const session = new ParticleSimulationSession(budget)
    const source = layer.particleEmitter!.simulation!
    try {
      const birth = await session.prepareFrame(scene, layer, 100)
      const atHalf = await session.prepareFrame(scene, layer, 600)
      const atEnd = await session.prepareFrame(scene, layer, 1100)
      // Independent oracle. Rate integrates 10*.5 + 20*.5. The
      // zero-time burst's semi-implicit Euler velocity uses a=2 then a=4.
      // x=.1*sum(.2,.4,.6,.8,1,1.4,1.8,2.2,2.6,3)=1.4 m.
      expect(birth.particles).toHaveLength(1)
      expect(atHalf.particles).toHaveLength(1 + 5)
      expect(atEnd.particles).toHaveLength(1 + 15)
      expect(atHalf.particles[0].position[0]).toBeCloseTo(0.3, 12)
      expect(atHalf.particles[0].velocity[0]).toBeCloseTo(1, 12)
      expect(atEnd.particles[0].position[0]).toBeCloseTo(1.4, 12)
      expect(atEnd.particles[0].velocity[0]).toBeCloseTo(3, 12)

      const recipe = createParticleBakeRecipe(scene, layer, 0, 10, 1024 * 1024)
      expect(recipe.parameterTimelineHash).toBeTruthy()
      const staged = await new ParticleBakeAdapter(scene, budget).prepare(recipe, {
        signal: new AbortController().signal, reportProgress: () => {},
      })
      try {
        const reopened = await new ParticlePlaybackCodec().decode(staged.withEncodedBytes(bytes => bytes.slice(0)))
        expect(reopened.frame(5)).toEqual(atHalf)
        expect(reopened.frame(10)).toEqual(atEnd)
      } finally { staged.release() }

      const renderAt = prepareRenderFrame(scene, 375)
      const evaluated = renderAt.scene.layers[0]
      expect(evaluated.opacity).toBeCloseTo(0.53, 12)
      expect(evaluated.particleEmitter!.particle.size.min).toBeCloseTo(7.5, 12)
      expect(evaluated.particleEmitter!.simulation).toBe(source)
      expect(renderAt.overrides.get('layers.' + layer.id + '.' + gravityX)).toBeUndefined()
      // Defensively ignore raw externally supplied graph projection entries.
      expect(prepareRenderFrame(scene, 375, new Map([['layers.' + layer.id + '.' + gravityX, 80]]))
        .scene.layers[0].particleEmitter!.simulation).toBe(source)
      expect((await session.prepareFrame(scene, evaluated, 1100)).identity).toEqual(atEnd.identity)
    } finally { session.dispose() }
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('keeps lifetime endpoints optional in saved source and samples a reproducible range at birth only', async () => {
    const scene = fixture([track(minimum, 1, 3), track(maximum, 2, 4)])
    const layer = scene.layers[0], source = layer.particleEmitter!.simulation!
    const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
    try {
      const first = await session.prepareFrame(scene, layer, 100)
      const half = await session.prepareFrame(scene, layer, 600)
      const next = await session.prepareFrame(scene, layer, 700)
      const lifetime = first.particles[0].lifetimeSeconds
      expect(lifetime).toBeGreaterThanOrEqual(1); expect(lifetime).toBeLessThan(2)
      expect(half.particles[0].lifetimeSeconds).toBe(lifetime)
      expect(next.particles[0].lifetimeSeconds).toBe(lifetime)
      expect(next.particles.at(-1)!.lifetimeSeconds).toBeGreaterThanOrEqual(3)
      expect(next.particles.at(-1)!.lifetimeSeconds).toBeLessThan(4)
      expect(source.asset.parameters.initialize.lifetimeMinSeconds).toBeUndefined()
      session.reset(layer.id)
      expect((await session.prepareFrame(scene, layer, 700)).particles.map(particle => particle.lifetimeSeconds))
        .toEqual(next.particles.map(particle => particle.lifetimeSeconds))

      const inverted = fixture([track(minimum, 5, 5), track(maximum, 2, 2)])
      await expect(session.prepareFrame(inverted, inverted.layers[0], 100)).rejects.toThrow(/ordered/)
    } finally { session.dispose() }
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('diffs only active physical channel keys and preserves a connected socket’s dormant ownership', () => {
    const scene = fixture(), layer = scene.layers[0]
    const recipe = createParticleBakeRecipe(scene, layer)
    const physicalEdit = { ...scene, timelines: [scene.timelines[0], lane('active-physics', [track(rate, 10, 18)])] }
    const paintEdit = { ...scene, timelines: [lane('earlier-visuals', [track(size, 4, 30)]), scene.timelines[1]] }
    expect(isParticleBakeCurrent(physicalEdit, recipe)).toBe(false)
    expect(isParticleBakeCurrent(paintEdit, recipe)).toBe(true)

    const initial = layer.particleEmitter!.simulation!, topology = initial.asset.topology
    const socket: ParticleSimulationSource = { ...initial, asset: { ...initial.asset, topology: { ...topology,
      nodes: [...topology.nodes, { id: 'literal-rate', kind: 'data.scalar', types: { unit: 'particle/s' } }],
      links: [...topology.links, { from: { node: 'literal-rate', port: 'value' }, to: { node: 'emit', port: 'rate' } }],
    }, parameters: { ...initial.asset.parameters, 'literal-rate': { value: 10 } } } }
    const connected = withParticleSimulation(layer, socket)
    expect(particleParameterChannel(connected, rate)).toMatchObject({ path: rate, active: false })
    const connectedScene = { ...scene, layers: [connected], timelines: [lane('ignored', [track(rate, 50, 99)])] }
    expect(createParticleBakeRecipe(connectedScene, connected).parameterTimelineHash).toBeUndefined()
    expect(particleSceneDependencyHash(connectedScene, socket, layerId))
      .toBe(particleSceneDependencyHash({ ...connectedScene, timelines: [] }, socket, layerId))
  })

  it('accepts an older unkeyed E1 playback and requires rebaking only after its live physical clock changes', () => {
    const old = fixture([]), layer = old.layers[0], recipe = createParticleBakeRecipe(old, layer)
    expect(recipe.parameterTimelineHash).toBeUndefined()
    const accepted = (scene: ChronoScene, id: string) => makeApplyParticleBakeCmd(createParticleBakeRecipe(scene, scene.layers[0]),
      { id, name: id + '.chptcl', type: 'particlePlayback', url: 'data:fixture' }, id).execute(scene)
    const unkeyed = accepted(old, 'legacy-clip')
    expect(unkeyed.layers[0].particleEmitter!.playback).not.toHaveProperty('parameterTimelineHash')
    const base = createParticleSimulation('recorded-input')
    const child: ParticleSimulationSource = { ...base, asset: { ...base.asset, parameters: {
      ...base.asset.parameters, emit: { ...base.asset.parameters.emit,
        shape: 'recordedParticle', recordingLayerId: layerId, recordingParticleId: '1' },
    } } }
    expect(particleEmissionInputs(unkeyed, child, 'other-emitter').recordings).toHaveLength(1)
    const keyed = { ...unkeyed, timelines: [lane('new-physics', [track(rate, 10, 20)])] }
    expect(() => particleEmissionInputs(keyed, child, 'other-emitter')).toThrow(/physics Timeline changed/)
    const refreshed = accepted(keyed, 'updated-clip')
    assertParticleSceneSources(refreshed)
    expect(refreshed.layers[0].particleEmitter!.playback?.parameterTimelineHash).toBeTruthy()
    expect(particleEmissionInputs(refreshed, child, 'other-emitter').recordings).toHaveLength(1)
    expect(() => particleEmissionInputs({ ...refreshed, timelines: [] }, child, 'other-emitter')).toThrow(/Re-bake/)
  })
})
