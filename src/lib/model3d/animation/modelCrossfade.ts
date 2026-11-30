import type { AnimatableValue, Layer, Timeline } from '../../types'
import { evaluateTimelines, type OverrideMap } from '../../evaluator'
import { interpolateAnimatableValues } from '../../animation/typedValues'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import { readModelChannelValue } from './modelChannels'

/** A single-pass overlap at the end of the outgoing clip. Both times are
 * Timeline-local milliseconds; zero length is never sampled. */
export function modelCrossfadeWindow(from: Timeline, to: Timeline, requestedMs: number) {
  const overlapMs = Math.min(from.durationMs, to.durationMs, Math.max(1, requestedMs))
  return { overlapMs, startMs: from.durationMs - overlapMs, durationMs: from.durationMs + to.durationMs - overlapMs }
}

/** Sample clips against their common authored base with an absolute preview
 * clock. Unkeyed channels fade to/from base. Scalar degree tracks retain
 * winding, quaternions use shortest arcs and discrete values switch at 50%.
 * The function neither advances a transport nor mutates clips or source. */
export function sampleModelCrossfade(layer: Layer, from: Timeline, to: Timeline, requestedMs: number, timeMs: number): OverrideMap {
  const window = modelCrossfadeWindow(from, to, requestedMs)
  const time = Math.min(window.durationMs, Math.max(0, timeMs))
  const sample = (clip: Timeline, localTimeMs: number) =>
    evaluateTimelines([clip], localTimeMs, { timelineId: clip.id, localTimeMs })
  if (time <= window.startMs) return sample(from, time)
  if (time >= from.durationMs) return sample(to, time - window.startMs)
  const a = sample(from, time), b = sample(to, time - window.startMs)
  const fraction = (time - window.startMs) / window.overlapMs
  const result: OverrideMap = new Map()
  const targets = new Set([...Array.from(a.keys()), ...Array.from(b.keys())])
  for (const target of Array.from(targets)) {
    const path = parseTrackTarget(target)?.propertyPath
    if (!path) continue
    const base = readModelChannelValue(layer, path) as AnimatableValue | undefined
    const left = a.get(target) ?? base, right = b.get(target) ?? base
    const value = left === undefined || right === undefined ? left ?? right
      : typeof left === 'boolean' ? fraction < .5 ? left : right
        : interpolateAnimatableValues(left, right, fraction, target)
    if (value !== undefined) result.set(target, value)
  }
  return result
}
