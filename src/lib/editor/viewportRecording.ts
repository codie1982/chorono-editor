import type { ChronoScene, Timeline } from '../types'
import { authoringTime } from '../timeline/authoring/timelineNavigation'
import { frameToMs, msToFrame } from '../timeline/coordinates'
import {
  mergeViewportRecordingKeys, viewportTransformKeys,
  type ScalarKeyEdit, type ViewportLayerChange,
} from './viewportKeyframes'

export type ViewportRecordingSample = ScalarKeyEdit & { timeMs: number }

export interface ViewportRecordClock {
  timelineId: string
  timeBasis: 'globalPlayback' | 'local'
  /** Read the live playback clock after applying each pointer sample. */
  getTimeMs: () => number
}

/** Collect one immutable value per changed scalar and local timeline frame.
 * Pointer samples during the same frame replace each other. Returning to the
 * drag's initial pose updates already recorded scalars with their evaluated
 * starting value. Nothing touches scene or history until pointer release. */
export function captureViewportRecording(scene: ChronoScene, clock: ViewportRecordClock) {
  const timeline = scene.timelines.find(item => item.id === clock.timelineId)
  const fps = scene.composition.frameRate
  if (!timeline || !Number.isFinite(fps) || fps <= 0) return null
  const captured = new Map<string, { initial: ScalarKeyEdit; frames: Map<number, ViewportRecordingSample> }>()
  /** Sample explicit scalars with the same frame clock and replacement rules. */
  function sampleScalars(samples: readonly (ScalarKeyEdit & { previousValue: number })[]) {
    const timeMs = authoringTime(timeline!, clock.getTimeMs(), clock.timeBasis)
    const frame = msToFrame(timeMs + 1e-6, fps)
    const frameTime = Math.min(timeline!.durationMs, frameToMs(frame, fps))
    const edits = new Map(samples.map(edit => [edit.target, edit]))
    captured.forEach((entry, target) => {
      entry.frames.set(frame, { ...(edits.get(target) ?? entry.initial), timeMs: frameTime })
      edits.delete(target)
    })
    edits.forEach(({ previousValue, ...edit }) => {
      const initial = { ...edit, value: previousValue }
      captured.set(edit.target, { initial, frames: new Map([[frame, { ...edit, timeMs: frameTime }]]) })
    })
  }
  return {
    sample(changes: readonly ViewportLayerChange[]) { sampleScalars(viewportTransformKeys(changes)) },
    sampleScalars,

    get hasSamples() { return captured.size > 0 },

    /** Detach a sorted batch at commit. Last samples in looped frames win. */
    read(): ReadonlyMap<string, readonly ViewportRecordingSample[]> {
      return new Map(Array.from(captured, ([target, {frames}]) => [
        target, Array.from(frames.values()).sort((a, b) => a.timeMs - b.timeMs),
      ]))
    },
  }
}

/** Apply one bounded capture to its authored timeline. Reuse track metadata,
 * add membership for new or pre-existing animated layers, and preserve other
 * timelines. The outer viewport transaction owns Undo and Redo. */
export function applyViewportRecording(timeline: Timeline,
  samples: ReadonlyMap<string, readonly ViewportRecordingSample[]>): Timeline {
  const remaining = new Map(samples)
  const tracks = timeline.tracks.map(track => {
    const captured = remaining.get(track.target)
    if (!captured?.length) return track
    remaining.delete(track.target)
    return { ...track, keyframes: mergeViewportRecordingKeys(track.keyframes, captured) }
  })
  remaining.forEach((captured, target) => {
    if (captured.length) tracks.push({ target, keyframes: mergeViewportRecordingKeys([], captured) })
  })
  const layerIds = timeline.layerIds ? new Set(timeline.layerIds) : null
  if (layerIds) {
    samples.forEach(captured => {
      if (captured.length) layerIds.add(captured[0].layerId)
    })
  }
  return { ...timeline, tracks, ...(layerIds ? { layerIds: Array.from(layerIds) } : {}) }
}
