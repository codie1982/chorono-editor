import type { ChronoScene, FollowPath } from '../types'
import { assertLayerAncestors } from '../scene/hierarchy/assertLayerAncestors'
import { drivenChannelReason } from '../timeline/authoring/keyableChannels'
import { isFollowPathSource, motionSourcePredicate } from '../path/followPathSource'
import { withFollowPathOrientation } from '../path/followPathOrientation'
import { makeUpdateLayerCmd } from './commands-layer'
import { makeKeyframeLayerSnapshotCmd, type EditorCommand } from './commands-keyframe'
import { makeBatchCmd } from './commands-batch'

export interface AssignMotionPathOptions extends Partial<Omit<FollowPath, 'pathLayerId' | 'attachment'>> {
  timelineId?: string
  /** Seed only an empty progress channel, within the layer range. */
  seedIfEmpty?: boolean
  /** Compatibility duration for the original MCP animation shortcut. */
  animateMs?: number
}

/** Bind an existing Path, Spline or Path Stroke with at least one segment. Preserve omitted settings,
 * existing progress keys, source identities and timeline membership. New or
 * changed bindings follow at the pivot. A settings edit on the same guide
 * preserves a legacy origin binding, avoiding an unexpected jump. Finite
 * offsetX/Y displace only the follower in composition pixels (+right, +down).
 * These axes are independent of the path normal and default to zero on read.
 * Invalid offsets or writes to driven channels fail before any edit. First
 * keys use timeline-local milliseconds. Legacy animateMs can create a missing
 * timeline; seedIfEmpty only uses an existing one. Undo restores the binding
 * and any seeded timeline state atomically. */
export function makeAssignMotionPathCmd(scene: ChronoScene, layerId: string, pathLayerId: string,
  options: AssignMotionPathOptions = {}): EditorCommand {
  const target = scene.layers.find(layer => layer.id === layerId)
  const path = scene.layers.find(layer => layer.id === pathLayerId)
  if (!target) throw new Error('Motion target layer does not exist.')
  if (!isFollowPathSource(path))
    throw new Error('Choose an existing Path, Spline or Path Stroke with at least one segment.')
  assertLayerAncestors(scene, target, { editable: true })
  if (!path || !motionSourcePredicate(scene.layers, layerId)(path))
    throw new Error('Motion path would create a circular link.')
  const { progress, rotationOffset, perpendicularOffset, offsetX, offsetY, animateMs, seedIfEmpty, timelineId } = options
  if (Object.hasOwn(options, 'attachment')) throw new Error('Follow Path attachment is managed by the assignment command.')
  if (progress !== undefined && (!Number.isFinite(progress) || progress < 0 || progress > 1)) throw new Error('Motion progress must be between 0 and 1.')
  if ([rotationOffset, perpendicularOffset].some(value => value !== undefined && !Number.isFinite(value)))
    throw new Error('Motion offsets must be finite.')
  if (animateMs !== undefined && (!Number.isFinite(animateMs) || animateMs < 0))
    throw new Error('Motion duration must be finite and non-negative.')
  const followPath = withFollowPathOrientation({
    ...target.followPath, pathLayerId, progress: progress ?? target.followPath?.progress ?? 0,
    ...(target.followPath?.pathLayerId !== pathLayerId ? { attachment: 'pivot' } : {}),
    ...(rotationOffset !== undefined ? { rotationOffset } : {}),
    ...(perpendicularOffset !== undefined ? { perpendicularOffset } : {}),
    ...(offsetX !== undefined ? { offsetX } : {}),
    ...(offsetY !== undefined ? { offsetY } : {}),
  }, options)
  for (const field of ['pathLayerId', 'progress', 'orientToPath', 'orientToNormal', 'rotationOffset', 'perpendicularOffset', 'offsetX', 'offsetY'] as const) {
    if (target.followPath && followPath[field] === target.followPath[field]) continue
    const reason = drivenChannelReason(scene, target, 'followPath.' + field)
    if (reason) throw new Error(reason)
  }
  const next = { ...target, followPath }
  const commands = [makeUpdateLayerCmd(layerId, next, target)]
  if (!seedIfEmpty && animateMs === undefined) return makeBatchCmd('Assign Motion Path', commands)

  const id = timelineId ?? scene.timelines[0]?.id ?? 'main'
  let timeline = scene.timelines.find(item => item.id === id)
  if (!timeline && animateMs === undefined) {
    if (timelineId !== undefined) throw new Error('The motion timeline does not exist.')
    return makeBatchCmd('Assign Motion Path', commands)
  }
  if (!timeline) {
    const added = { id, durationMs: Math.ceil(Math.max(animateMs ?? 0, 1) / 1000) * 1000,
      autoplay: true, loop: false, tracks: [], layerIds: [] }
    timeline = added
    commands.push({ label: 'Create motion timeline', execute: current => ({ ...current, timelines: [...current.timelines, added] }),
      undo: current => ({ ...current, timelines: current.timelines.filter(item => item.id !== id) }) })
  }
  const track = timeline.tracks.find(item => item.target === `layers.${layerId}.followPath.progress`)
  const start = animateMs !== undefined ? 0 : Math.max(0, target.startMs ?? 0)
  const end = Math.min(timeline.durationMs, animateMs !== undefined ? Math.max(1, animateMs) : target.endMs ?? timeline.durationMs)
  if (!track?.keyframes.length && end > start) {
    for (const [timeMs, value] of [[start, 0], [end, 1]]) {
      commands.push(makeKeyframeLayerSnapshotCmd(id, { ...next, followPath: { ...followPath, progress: value } },
        timeMs, ['followPath.progress']))
    }
  }
  return makeBatchCmd('Assign Motion Path', commands)
}
