import { describe, expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '../../defaults'
import { makeDeleteKfCmd } from '../../editor/commands-keyframe'
import { makeRemoveParticleGraphNodesCmd } from '../../editor/commands-particle-graph'
import { createParticleSimulation } from '../../particles/simulation/createParticleSimulation'
import { withParticleSimulation } from '../../particles/simulation/ParticleGraphEditing'
import { particleParameterPath } from '../../particles/simulation/ParticleParameterChannels'
import type { ChronoScene, Keyframe, Track } from '../../types'
import { makeAddAnimationCmd } from '../addAnimationCommand'
import { updateKfValue } from '../keyframeOps'
import { keyableChannels } from './keyableChannels'
import { prepareSetKey } from './setKey'
import { layerTimelineTracks } from './timelinePropertyScope'

const emitterId = 'sparks'
const rate = particleParameterPath('emit', 'rate')
const gravityX = particleParameterPath('gravity', 'acceleration', 0)
const gravityY = particleParameterPath('gravity', 'acceleration', 1)
const at = (path: string) => `layers.${emitterId}.${path}`
const first = (value: number): Keyframe => ({ id: 'recorded', timeMs: 350.125, value, easing: { type: 'easeOut' } })

function fixture(tracks: Track[] = []): ChronoScene {
  const layer = withParticleSimulation({ ...newParticleEmitterLayer(), id: emitterId }, createParticleSimulation('graph'))
  return {
    ...emptyScene(), layers: [layer],
    timelines: [{ id: 'first', durationMs: 1000, autoplay: true, loop: false, tracks: [{ target: at(rate), keyframes: [first(2)] }] },
      { id: 'active', durationMs: 1000, autoplay: true, loop: false, layerIds: [], tracks }],
  }
}

function setValue(scene: ChronoScene, path: string, value: number) {
  const target = at(path)
  return prepareSetKey(scene, { timelineId: 'active', layerIds: [emitterId], timeMs: first(0).timeMs,
    keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, value]]) })
}

describe('Particle Timeline commands', () => {
  it('upserts one selected-Timeline key without rewriting the graph literal or another Timeline', () => {
    const source = fixture([{ target: at(gravityX), keyframes: [first(1)] }])
    const { command, targets } = setValue(source, gravityX, -4.5)
    expect(targets).toEqual([at(gravityX)])
    const keyed = command!.execute(source)
    expect(keyed.layers).toBe(source.layers)
    expect(keyed.timelines[0]).toBe(source.timelines[0])
    expect(keyed.timelines[1].tracks[0].keyframes).toEqual([first(-4.5)])
    expect(keyed.timelines[1].layerIds).toEqual([emitterId])
    expect(command!.undo(keyed)).toEqual(source)
    expect(command!.execute(source)).toEqual(keyed)
  })

  it('exposes numeric leaves and unmaterialized lifetime endpoints without admitting structural paths', () => {
    const source = fixture()
    const current = source.layers[0]
    const all = keyableChannels(current, [], 'all', new Set()).map(channel => channel.path)
    expect(all).toContain(rate)
    expect(all).toContain(particleParameterPath('initialize', 'lifetimeMinSeconds'))
    expect(all).toContain(particleParameterPath('initialize', 'lifetimeMaxSeconds'))
    expect(all).not.toContain(particleParameterPath('initialize', 'lifetimeSeconds'))
    const structural = 'particleEmitter.simulation.asset.topology.nodes.0.id'
    expect(() => makeAddAnimationCmd('active', emitterId, structural).execute(source)).toThrow(/cannot be edited/i)
    const intervalKey = makeAddAnimationCmd('active', emitterId, particleParameterPath('initialize', 'lifetimeMinSeconds'), 300).execute(source)
    expect(intervalKey.timelines[1].tracks[0].keyframes[0].value).toEqual(current.particleEmitter!.simulation!.asset.parameters.initialize.lifetimeSeconds)
    expect(intervalKey.layers[0]).toBe(current)
  })

  it('rejects invalid time-lane values from the inspector and the general key editor', () => {
    const source = fixture([{ target: at(gravityY), keyframes: [first(2)] }])
    expect(setValue(source, rate, -1).command).toBeNull()
    expect(setValue(source, particleParameterPath('initialize', 'lifetimeMinSeconds'), 0).command).toBeNull()
    expect(() => updateKfValue(source, 'active', at(gravityY), 'recorded', 1e7)).toThrow(/numeric range/)
  })

  it('keeps dormant tracks accessible for deletion and excludes them from new key authoring', () => {
    const track = { target: at(rate), keyframes: [first(2)] }
    const source = fixture([track])
    const original = source.layers[0]
    const layer = { ...original, particleEmitter: { ...original.particleEmitter!, mode: 'simple' as const } }
    const dormant = { ...source, layers: [layer] }
    expect(layerTimelineTracks(layer, [track])).toEqual([track])
    expect(setValue(dormant, rate, 23).command).toBeNull()
    expect(makeDeleteKfCmd('active', track.target, track.keyframes[0]).execute(dormant).timelines[1].tracks[0].keyframes).toEqual([])
  })

  it('prunes only keys owned by the removed node across timelines and restores them in one Undo', () => {
    const persistent = { target: at(gravityY), keyframes: [first(3)] }
    const source = fixture([{ target: at(rate), keyframes: [first(4)] }, persistent])
    const remove = makeRemoveParticleGraphNodesCmd(emitterId, { kind: 'remove', ids: ['emit'] })
    const deleted = remove.execute(source)
    expect(deleted.timelines[0].tracks).toEqual([])
    expect(deleted.timelines[1].tracks).toEqual([persistent])
    expect(deleted.layers[0].particleEmitter?.simulation?.asset.topology.nodes.find(node => node.id === 'emit')).toBeUndefined()
    expect(remove.undo(deleted)).toEqual(source)
    expect(remove.execute(source)).toEqual(deleted)
  })
})
