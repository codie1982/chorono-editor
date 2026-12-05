import { createNumericTrackSampler } from '../../evaluator'
import { buildParamValues } from '../../runtime/paramResolver'
import { propertyPathsOverlap } from '../../scene/properties/propertyPathsOverlap'
import { computeLocalTime } from '../../timeline/playbackTime'
import type { ChronoScene, ParameterWire } from '../../types'
import { readWireSource } from '../../wiring/WireSource'
import { evaluateWireExpression } from '../../wiring/WireExpression'
import { paramRefKey } from '../../wiring/helpers'
import { particleParameterAddress, particleParameterChannel, particleParameterChannelsForSource, sampleParticleParameter, type ParticleParameterChannel } from '../simulation/ParticleParameterChannels'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'

/** Compile a deterministic source at composition milliseconds for one solver
 * input. Only authored defaults and independent numeric timeline tracks have
 * a history available during seek and Bake. Other live writers are explicit
 * capability failures. Legacy pre-wire reads remain pre-wire in the solver. */
export function prepareParticleWireInput(scene: ChronoScene, wire: ParameterWire) {
  const { source, target, expression, clamp } = wire
  const layer = source.layerId ? scene.layers.find(item => item.id === source.layerId) : undefined
  const sourceKey = paramRefKey(source)
  const pathMatches = (path: string | undefined) => propertyPathsOverlap(path, source.propertyPath)
  const stateTimelines = new Set(scene.stateMachines?.flatMap(machine => machine.states.map(state => state.timelineId)))
  if (target.valueType !== 'number' || source.modifierId || source.layerId && (!layer || layer.instanceOf)
    || layer && ([layer.paramBindings, layer.propertyExpressions?.fields].some(fields => Object.keys(fields ?? {}).some(pathMatches))
      || scene.bindings.some(binding => binding.target.type === 'layerProperty' && binding.target.layerId === layer.id && pathMatches(binding.target.property))
      || layer.type === 'model3d' && /^model3d/.test(source.propertyPath))) {
    throw new Error('Particle Wire sources require an authored scene parameter or an independent numeric layer channel.')
  }
  const params = buildParamValues(scene.parameters, new Map())
  const authored = readWireSource(wire, new Map(), params, scene.layers)
  if (typeof authored !== 'number') throw new Error('Particle Wire source has no finite authored number.')
  const tracks = layer ? scene.timelines.flatMap(timeline => timeline.tracks.flatMap(track => {
    if (!propertyPathsOverlap(sourceKey, track.target)) return []
    if (track.target !== sourceKey || stateTimelines.has(timeline.id) || track.keyframes.some(key => typeof key.value !== 'number')) {
      throw new Error('Particle Wire sources require independent numeric timeline tracks. Bake state-owned or compound tracks to keys first.')
    }
    if (!track.keyframes.length && (!track.controller || track.controller.type === 'keyframe')) return []
    return [{ timeline, track, sample: createNumericTrackSampler(track) }]
  })) : []
  if (tracks.length && layer && particleParameterAddress(source.propertyPath)) {
    throw new Error('Use an independent numeric timeline source; particle node tracks belong to the fixed-step solver.')
  }
  const records = tracks.map(({ timeline, track }) => ({ id: timeline.id, durationMs: timeline.durationMs,
    loop: timeline.loop, loopCount: timeline.loopCount, pingPong: timeline.pingPong, track }))
  return {
    signature: { source, target, expression, clamp, authored, tracks: records },
    /** Sample upstream authored motion at this exact fixed-step time. */
    read(timeMs: number) {
      let value = authored
      for (const { timeline, sample } of tracks) {
        const current = sample(computeLocalTime(timeline, timeMs))
        if (typeof current === 'number' && Number.isFinite(current)) value = current
      }
      return value
    },
  }
}

export interface ParticleWireInput {
  readonly channel: ParticleParameterChannel
  readonly signature: ReturnType<typeof prepareParticleWireInput>['signature']
  sample(timeMs: number): number
}

/** Prepare only active, uniquely owned solver channels. Timelines retain the
 * existing fallback on a failed formula. Dormant graph sockets keep their
 * authored wire record without contributing to the active simulation. */
export function particleWireInputs(scene: ChronoScene, source: ParticleSimulationSource, emitterId: string): ParticleWireInput[] {
  const channels = new Map(particleParameterChannelsForSource(source).filter(channel => channel.active).map(channel => [channel.path, channel]))
  const seen = new Set<string>()
  return (scene.parameterWires ?? []).flatMap(wire => {
    const channel = wire.enabled && wire.target.layerId === emitterId ? channels.get(wire.target.propertyPath) : undefined
    if (!channel) return []
    if (seen.has(channel.path)) throw new Error('Multiple Wires drive the same particle channel.')
    seen.add(channel.path)
    const input = prepareParticleWireInput(scene, wire)
    return [{ channel, signature: input.signature, sample(timeMs: number) {
      const result = evaluateWireExpression(wire, input.read(timeMs))
      if (typeof result !== 'number') throw new Error('Particle Wire output must be numeric.')
      return result
    } }]
  })
}

const inspectionInputs = new WeakMap<ChronoScene, WeakMap<ParameterWire, ReturnType<typeof prepareParticleWireInput>>>()

/** Sample a solver Wire for a visual/diagnostic frame at the exact authored
 * composition time. Non-particle Wires use the ordinary scene-frame contract.
 * Cached plans borrow immutable source and disappear with the source scene. */
export function inspectParticleWireAt(scene: ChronoScene, wire: ParameterWire, timeMs: number) {
  if (!particleParameterAddress(wire.target.propertyPath)) return
  const owner = scene.layers.find(layer => layer.id === wire.target.layerId)
  const channel = owner && particleParameterChannel(owner, wire.target.propertyPath)
  if (!channel?.active) throw new Error('Particle Wire target is not an active input.')
  let readers = inspectionInputs.get(scene)
  if (!readers) { readers = new WeakMap(); inspectionInputs.set(scene, readers) }
  let input = readers.get(wire)
  if (!input) { input = prepareParticleWireInput(scene, wire); readers.set(wire, input) }
  const source = input.read(timeMs)
  const value = sampleParticleParameter(channel, evaluateWireExpression(wire, source))
  if (value === undefined) throw new Error('Particle Wire output must be numeric.')
  return { source, value }
}
