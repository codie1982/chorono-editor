import type { ChronoScene, Timeline, Vec2 } from '../types'
import type { EditorCommand } from './commands-keyframe'
import { makeUpdateLayerCmd } from './commands-layer'
import { makeBatchCmd } from './commands-batch'
import { assertLayerAncestors } from '../scene/hierarchy/assertLayerAncestors'
import { assertTimelineEditTarget } from '../timeline/authoring/timelinePropertyScope'
import type { ViewportRecordingSample } from './viewportRecording'
import { applyViewportRecording } from './viewportRecording'
import {
  assertViewportTrackOwnership, buildViewportKeyframeCommands, replaceViewportTimelineCommand,
  type ViewportKeyframeOptions, type ViewportLayerChange,
} from './viewportKeyframes'

/** One native viewport commit's complete source/key plan. The caller owns its
 * history transaction. Recording samples are multiple local frame poses from
 * the same gesture and replace single-time Auto keying. */
export type PlanViewportTransform = (scene: ChronoScene, changes: readonly ViewportLayerChange[],
  recording?: ReadonlyMap<string, readonly ViewportRecordingSample[]>) => EditorCommand[]

/** Resolve viewport Manual movement against immutable authoring source. Deltas
 * are in each edited layer's parent axes. Shift base X/Y and the same existing
 * keys without changing their channel, time, ID, interpolation or metadata.
 * The same shadow state can be painted in the canvas during a drag. */
export function offsetViewportPositions(scene: ChronoScene, changes: readonly ViewportLayerChange[],
  timelineId: string): { changes: readonly ViewportLayerChange[]; timeline?: Timeline } {
  const offsets = new Map<string, number>()
  const normalized = changes.map(change => {
    if (!change.positionDelta) return change
    const transform = { ...change.next.transform }
    for (const axis of ['x', 'y'] as const) {
      if (!change.changedProperties?.includes(`transform.${axis}`)) continue
      const delta = change.positionDelta[axis]
      transform[axis] = change.prev.transform[axis] + delta
      if (delta !== 0) offsets.set(`layers.${change.next.id}.transform.${axis}`, delta)
    }
    return { ...change, next: { ...change.next, transform } }
  })
  if (!offsets.size) return { changes: normalized }
  assertViewportTrackOwnership(scene, timelineId, new Set(offsets.keys()))
  const before = scene.timelines.find(item => item.id === timelineId)
  let changed = false
  const tracks = before?.tracks.map(track => {
    const delta = offsets.get(track.target)
    if (delta === undefined || !track.keyframes.length) return track
    changed = true
    return { ...track, keyframes: track.keyframes.map(key => {
      if (typeof key.value !== 'number' || !Number.isFinite(key.value + delta)) throw new Error('Position keys must be finite numbers.')
      return { ...key, value: key.value + delta }
    }) }
  })
  return { changes: normalized, timeline: before && changed ? { ...before, tracks: tracks! } : undefined }
}

/** Stage manual offsets, single-time Auto keys or recorded frames after
 * resolving the source gesture. Construction is immutable and rejects invalid
 * track ownership or collisions before returning executable history commands. */
export function buildViewportTransformCommands(scene: ChronoScene, changes: readonly ViewportLayerChange[],
  options: ViewportKeyframeOptions, recording?: ReadonlyMap<string, readonly ViewportRecordingSample[]>): EditorCommand[] {
  const before = scene.timelines.find(item => item.id === options.timelineId)
  if (!options.autoKeyframe && options.manualPositionOffset) {
    const edit = offsetViewportPositions(scene, changes, options.timelineId)
    return [
      ...edit.changes.map(change => makeUpdateLayerCmd(change.prev.id, change.next, change.prev)),
      ...(before && edit.timeline ? [replaceViewportTimelineCommand(before, edit.timeline)] : []),
    ]
  }
  const source = changes.map(change => makeUpdateLayerCmd(change.prev.id, change.next, change.prev))
  if (!recording?.size || !before) return [...source, ...buildViewportKeyframeCommands(scene, changes, options)]
  assertViewportTrackOwnership(scene, options.timelineId, new Set(Array.from(recording.keys())))
  recording.forEach((_, target) => assertTimelineEditTarget(scene, options.timelineId, target))
  const after = applyViewportRecording(before, recording)
  return [...source, replaceViewportTimelineCommand(before, after)]
}

/** Apply the viewport's Manual position semantics to an explicit authoring
 * target. Delta is in the layer parent's axes, in pixels. Existing X/Y keys
 * move in value with the source transform and retain their times and IDs. */
export function prepareLayerPositionOffset(scene: ChronoScene, timelineId: string, layerId: string, delta: Vec2): EditorCommand {
  const layer = scene.layers.find(item => item.id === layerId)
  if (!layer) throw new Error('Choose an existing layer to move.')
  if (!scene.timelines.some(item => item.id === timelineId)) throw new Error('Choose an existing Timeline to move the position keys.')
  if (!delta || typeof delta !== 'object' || Object.keys(delta).some(key => key !== 'x' && key !== 'y')
      || !Number.isFinite(delta.x) || !Number.isFinite(delta.y) || delta.x === 0 && delta.y === 0
      || !Number.isFinite(layer.transform.x + delta.x) || !Number.isFinite(layer.transform.y + delta.y)) {
    throw new Error('Supply a finite nonzero parent-space position offset.')
  }
  assertLayerAncestors(scene, layer, { editable: true })
  const changedProperties = (['x', 'y'] as const).filter(axis => delta[axis] !== 0).map(axis => `transform.${axis}`)
  for (const property of changedProperties) assertTimelineEditTarget(scene, timelineId, `layers.${layer.id}.${property}`)
  const commands = buildViewportTransformCommands(scene, [{ prev: layer, next: layer, positionDelta: delta, changedProperties }],
    { timelineId, timeMs: 0, timeBasis: 'local', autoKeyframe: false, manualPositionOffset: true })
  return makeBatchCmd('Move Layer and Position Keys', commands)
}
