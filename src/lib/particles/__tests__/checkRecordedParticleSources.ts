import type { ChronoScene } from '@/lib/types'
import { assetSourcePool } from '@/lib/asset/sources'
import { makeApplyParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { portableSceneInScope } from '@/lib/export/portable'
import { OutputResources } from '@/lib/export/resources'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { ResourceBudget } from '@/lib/resources/budget'
import { createParticleBakeRecipe, ParticleBakeAdapter } from '../bake/ParticleBakeAdapter'
import { ParticlePlaybackCodec } from '../playback/ParticlePlaybackCodec'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { particle2DFixture } from './particle2DFixture'

function expect(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

const near = (expected: number, actual: number) => Math.abs(expected - actual) < 1e-8

/**
 * Bake a real upstream solver. The downstream source reads only the applied
 * clip. An independent wall calculation gives the 0.849 m post-collision
 * centre, the 1 m contact point and the 0.45 s collision time.
 */
export async function checkRecordedParticleSources(destination: ChronoScene): Promise<string> {
  const budget = new ResourceBudget({ maxBytes: 160 * 1024 ** 2 })
  const output = new OutputResources({ budget, maxBytes: 64 * 1024 ** 2 })
  const upstream = particle2DFixture(1)
  const [wall, original] = upstream.layers
  const settings = original.particleEmitter!.simulation!
  const parent = withParticleSimulation({ ...original, id: 'recorded-emitter' }, {
    ...settings, asset: { ...settings.asset, parameters: { ...settings.asset.parameters,
      initialize: { ...settings.asset.parameters.initialize, lifetimeSeconds: .6 },
    } },
  })
  const emitter = destination.layers.find(layer => layer.id === 'emitter')!
  const source = emitter.particleEmitter!.simulation!
  const scene = { ...destination, layers: [wall, parent, emitter] }
  const recipe = createParticleBakeRecipe(scene, parent, 0, 9, 4 * 1024 ** 2)
  const stage = await new ParticleBakeAdapter(scene, budget).prepare(recipe, {
    signal: new AbortController().signal, reportProgress: () => {},
  })
  const bytes = stage.withEncodedBytes(current => current.slice())
  stage.release()
  const lease = assetSourcePool.create(new Blob([bytes]))
  try {
    const clip = await new ParticlePlaybackCodec().decode(bytes)
    const hit = clip.frame(5)?.hits[0]
    const recorded = clip.frame(5)?.particles[0]
    expect(hit && near(.45, hit.timeSeconds), 'Producer bake did not record the independent hit time')
    expect(recorded && Math.abs(recorded.position[0] - .849) < 1e-7, 'Producer bake missed the established collision tolerance')
    const applied = makeApplyParticleBakeCmd(recipe, {
      id: 'recorded-source-asset', type: 'particlePlayback', name: 'Source fixture.chptcl',
      url: lease.url, runtime: { objectUrl: lease.url },
    }, 'recorded-source-fixture').execute(scene)
    const pin = assetSourcePool.retainAssets(applied.assets)
    try {
      const childAt = (timeSeconds: number, recordingEventId?: string) => ({
        ...applied,
        layers: applied.layers.map(layer => layer.id === emitter.id ? withParticleSimulation(layer, {
          ...source, asset: { ...source.asset, parameters: { ...source.asset.parameters, emit: {
            shape: 'recordedParticle', position: [0, 0], count: 1, timeSeconds, recordingLayerId: parent.id, recordingParticleId: '1',
            ...(recordingEventId ? { recordingEventId } : {}),
          } } },
        }) : layer),
      })
      const read = async (value: ChronoScene, time: number) => {
        const session = new ParticleSimulationSession(budget)
        try { return await session.prepareFrame(value, value.layers.find(layer => layer.id === emitter.id)!, time) }
        finally { session.dispose() }
      }

      const held = await read(childAt(.5), 500)
      expect(held.particles.length === 1 && held.particles[0].position.every((axis, index) => axis === recorded.position[index]), `The recorded position birth missed the exact held tick: tick=${held.tick} child=${JSON.stringify(held.particles.map(particle => particle.position))}, source=${JSON.stringify(clip.frame(5)?.particles.map(particle => particle.position))}`)
      expect((await read(childAt(.7), 700)).particles.length === 0, 'A dead source still emitted new particles')

      const fromEvent = childAt(.05, hit.eventId)
      const portable = await output.run(async (scope, signal) => JSON.stringify(await portableSceneInScope(fromEvent, scope, signal)))
      try {
        const reopened = parseSceneJson(portable.value, true)
        expect((await read(reopened, 499)).particles.length === 0, 'The delayed source event emitted early')
        const eventFrame = await read(reopened, 500)
        expect(eventFrame.particles.length === 1 && near(1, eventFrame.particles[0].position[0])
          && near(.5, eventFrame.particles[0].birthTimeSeconds)
          && eventFrame.events.some(event => event.type === 'birth' && event.sourceEventId === hit.eventId),
        `Portable event source lost point, delay or ID: child=${JSON.stringify(eventFrame.particles)} events=${JSON.stringify(eventFrame.events)}`)
      } finally { portable.release() }
    } finally { pin.release() }
  } finally { lease.release(); output.dispose() }
  return 'Applied recording → held centre 0.849 m, no birth after death, exact event point 1 m with 50 ms delay, portable event lineage'
}
