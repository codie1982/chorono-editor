import { createNumericTrackSampler } from '@/lib/evaluator'
import { computeLocalTime } from '@/lib/timeline/playbackTime'
import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import type { ChronoScene, Timeline, Track } from '@/lib/types'
import { isParticleParameterKeyValue, particleParameterChannelsForSource, sampleParticleParameter,
  type ParticleParameterChannel } from '../simulation/ParticleParameterChannels'
import type { ParticleWireInput } from './ParticleWireInputs'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'
import type { ParticleNodeParameters, ParticleSimulationSource } from '../simulation/ParticleSimulationSource'

interface ChannelTrack { readonly track: Track; readonly channel: ParticleParameterChannel }
interface ParameterTimeline { readonly timeline: Timeline; readonly tracks: readonly ChannelTrack[] }

/** Select only live numeric inputs of this exact authored emitter. Timeline
 * order matches evaluateTimelines. A connected socket or the inactive wind mode
 * may keep dormant tracks without entering this physics read set. */
export function particleParameterTimelines(scene: ChronoScene, source: ParticleSimulationSource, emitterId: string): ParameterTimeline[] {
  const prefix = 'layers.' + emitterId + '.'
  const channels = new Map(particleParameterChannelsForSource(source).filter(channel => channel.active)
    .map(channel => [prefix + channel.path, channel]))
  if (!channels.size) return []
  return scene.timelines.flatMap(timeline => {
    const tracks = timeline.tracks.flatMap(track => {
      const channel = channels.get(track.target)
      if (!channel || !track.keyframes.length && (!track.controller || track.controller.type === 'keyframe')) return []
      if (track.keyframes.some(key => !isParticleParameterKeyValue(channel, key.value)))
        throw new Error(`Invalid particle key value for ${track.target}`)
      return [{ track, channel }]
    })
    return tracks.length ? [{ timeline, tracks }] : []
  })
}

/** A serializable read-set contribution for live, bake and clip-staleness
 * checks. Names, markers, layout and art-only tracks carry no physics
 * weight. Equal-time key order is preserved in the physical sample record. */
function particleParameterTimelineRecord(timelines: readonly ParameterTimeline[]) {
  return timelines.map(({ timeline, tracks }) => ({
    durationMs: timeline.durationMs, loop: timeline.loop, loopCount: timeline.loopCount, pingPong: timeline.pingPong,
    tracks: tracks.map(({ track }) => ({
      target: track.target, controller: track.controller, easeCurve: track.easeCurve,
      timeWarp: track.timeWarp, multiplierCurve: track.multiplierCurve, multiplierAmplitude: track.multiplierAmplitude,
      modifiers: track.modifiers, outOfRange: track.outOfRange,
      keyframes: track.keyframes.map(({ timeMs, value, easing, tangentMode, segmentModifiers }) =>
        ({ timeMs, value, easing, tangentMode, segmentModifiers })),
    })),
  }))
}

/** Identify the reference-profile clock and its effective physics tracks.
 * Omit the contribution so legacy unkeyed dependencies stay byte-for-byte stable. */
export function particleParameterTimelineHash(timelines: readonly ParameterTimeline[]): string | undefined {
  return timelines.length ? hashCanonicalRecords('particle-keyed-parameters-v1', [canonicalJson(particleParameterTimelineRecord(timelines))]) : undefined
}

/** Compile borrowed tracks once. For each fixed interval, project the later
 * timeline's latest finite sample onto that node's private parameter copy.
 * Maps and vectors are interval-local; source, clocks and track state are
 * never modified. Seconds relative to the emitter become composition ms.
 * Deterministic Wires apply after keys and keep those values on formula failure. */
export function prepareParticleParameterSampler(
  timelines: readonly ParameterTimeline[], source: ParticleSimulationSource, originTimeMs: number, wires: readonly ParticleWireInput[] = [],
): ((localSeconds: number) => ReadonlyMap<string, ParticleNodeParameters>) | undefined {
  if (!timelines.length && !wires.length) return
  const compiled = timelines.map(({ timeline, tracks }) => ({ timeline,
    tracks: tracks.map(({ track, channel }) => ({ channel, sample: createNumericTrackSampler(track) })) }))
  const parameterOwners = new Set([...timelines.flatMap(({ tracks }) => tracks.map(({ channel }) => channel.nodeId)),
    ...wires.map(({ channel }) => channel.nodeId)])
  const base = new Map(source.asset.topology.nodes.filter(node => parameterOwners.has(node.id)).map(node =>
    [node.id, { ...defaultParticleParameters(node.kind as Parameters<typeof defaultParticleParameters>[0], 2), ...source.asset.parameters[node.id] }]))
  return localSeconds => {
    const absoluteTimeMs = originTimeMs + localSeconds * 1000
    const next = new Map<string, ParticleNodeParameters>()
    const apply = (channel: ParticleParameterChannel, sample: unknown) => {
      const value = sampleParticleParameter(channel, sample)
      if (value === undefined) return
      const { nodeId, field, axis } = channel
      const current = next.get(nodeId) ?? base.get(nodeId)!
      if (axis === undefined) {
        next.set(nodeId, { ...current, [field]: value })
      } else {
        const vector = field === 'acceleration' ? current.acceleration : current.velocity
        if (!vector || vector.length !== 2) throw new Error(`Particle vector channel is unavailable: ${channel.path}`)
        next.set(nodeId, { ...current, [field]: axis === 0 ? [value, vector[1]] : [vector[0], value] })
      }
    }
    for (const { timeline, tracks } of compiled) {
      const localTimeMs = computeLocalTime(timeline, absoluteTimeMs)
      for (const { channel, sample } of tracks) apply(channel, sample(localTimeMs))
    }
    for (const wire of wires) {
      let value: number
      try { value = wire.sample(absoluteTimeMs) } catch { continue }
      apply(wire.channel, value)
    }
    return next
  }
}
