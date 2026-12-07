import type { ChronoScene, Keyframe, Timeline, Track } from '../types'
import type { EditorCommand } from '../editor/commands-keyframe'
import { evaluateNumericTrack, evaluateTrack } from '../evaluator'
import { compareKeyTime, boundedKeyTime, sameKeyTime } from '../timeline/authoring/keyTimePolicy'
import { applyKeyframeBatch, type KeyTimeMove, type KeyInsertion, type KeyframeBatchOptions } from '../timeline/authoring/keyframeBatch'
import { assertTimelineEditTarget } from '../timeline/authoring/timelinePropertyScope'
import { parseTrackTarget } from '../timeline/TrackTargetParser'
import { isScalarNumericTrack } from '../animation/typedValues'
import { insertCurveKeyframe } from '../timeline/curveEditing'

export interface DopeTimeRange {
  startMs: number
  endMs: number
  excludeStart?: boolean
  excludeEnd?: boolean
}

interface ClipboardTrack {
  signature: string
  target: string
  keys: readonly Keyframe[]
}

export interface DopeTimeClipboard {
  timelineId: string
  durationMs: number
  tracks: readonly ClipboardTrack[]
}

export type DopeSheetEdit =
  | { kind: 'move' | 'slide' | 'scale-keys' | 'align' | 'duplicate'; keys: ReadonlySet<string>; amount: number; pivotMs: number; snapStepMs?: number; softMove?: { radiusMs: number; falloff: number } }
  | { kind: 'delete-keys'; keys: ReadonlySet<string> }
  | { kind: 'add-key'; timeMs: number }
  | { kind: 'insert-time' | 'insert-hold' | 'delete-time' | 'reverse-time' | 'move-range' | 'position-range'; range: DopeTimeRange }
  | { kind: 'scale-time'; range: DopeTimeRange; factor: number }
  | { kind: 'paste-time'; range: DopeTimeRange; clipboard: DopeTimeClipboard; relative: boolean }
  | { kind: 'recouple-range' }

/** Match a semantic property path and sampled value kind when mapping clipboard rows.
 *  Model object IDs are omitted only where the path explicitly declares their role. */
function trackSignature(track: Track): string {
  const path = parseTrackTarget(track.target)?.propertyPath ?? track.target
  const property = path.replace(/\.(objectsById|instances|nodes|jointRotations)\.[^.]+/g, '.$1.*')
  const value = track.keyframes[0]?.value
  const kind = typeof value === 'object' ? ('kind' in value ? value.kind : 'x' in value ? 'vector' : 'color') : typeof value
  return JSON.stringify([property, kind])
}

function contains(range: DopeTimeRange, time: number): boolean {
  if (sameKeyTime(time, range.startMs)) return !range.excludeStart
  if (sameKeyTime(time, range.endMs)) return !range.excludeEnd
  return time > range.startMs && time < range.endMs
}

/** Selected source rows include filtered descendant targets once, without depending on display order. */
export function keysInDopeTimeRange(tracks: readonly Track[], range: DopeTimeRange): Set<string> {
  return new Set(tracks.flatMap(track => track.keyframes.filter(key => contains(range, key.timeMs)).map(key => key.id)))
}

function timeRange(range: DopeTimeRange, durationMs: number, allowPoint = false): DopeTimeRange {
  const startMs = boundedKeyTime(range.startMs, durationMs), endMs = boundedKeyTime(range.endMs, durationMs)
  if (startMs > endMs || !allowPoint && sameKeyTime(startMs, endMs)) throw new Error('Choose a time range with a positive duration.')
  return { ...range, startMs, endMs }
}

/** Capture a time block including empty spans, stable source identity and exact key metadata. */
export function copyDopeTime(timeline: Timeline, tracks: readonly Track[], input: DopeTimeRange): DopeTimeClipboard {
  const range = timeRange(input, timeline.durationMs)
  return { timelineId: timeline.id, durationMs: range.endMs - range.startMs, tracks: tracks.map(track => ({
    signature: trackSignature(track), target: track.target,
    keys: track.keyframes.filter(key => contains(range, key.timeMs)).sort(compareKeyTime)
      .map(key => ({ ...structuredClone(key), timeMs: key.timeMs - range.startMs })),
  })) }
}

/** Return independently positioned controller bounds, or the live first/last keys. */
export function dopeTrackRange(track: Track): readonly [number, number] | undefined {
  if (!track.keyframes.length) return undefined
  const times = track.keyframes.map(key => key.timeMs)
  return [track.outOfRange?.rangeStartMs ?? Math.min(...times), track.outOfRange?.rangeEndMs ?? Math.max(...times)]
}

function withPositionedRange(track: Track, range?: DopeTimeRange): Track {
  const { rangeStartMs, rangeEndMs, ...policy } = track.outOfRange ?? { before: 'constant', after: 'constant' }
  if (range && range.startMs === rangeStartMs && range.endMs === rangeEndMs) return track
  if (!range && rangeStartMs === undefined && rangeEndMs === undefined) return track
  if (!range && policy.before === 'constant' && policy.after === 'constant' && !('loopBlendMs' in policy) && !('relativeMode' in policy)) {
    const { outOfRange: _policy, ...ordinary } = track
    return ordinary
  }
  return { ...track, outOfRange: range ? { ...policy, version: 2, rangeStartMs: range.startMs, rangeEndMs: range.endMs } : policy }
}

/** Continuous segment reflection carries the former outgoing controls to the new leading key.
 *  Switch the open side of a Hold so exact key values and the reflected plateau both survive. */
function reflectSegment(at: Keyframe, former: Keyframe): Keyframe {
  const { type, bezier, holdSide } = former.easing
  const easing: Keyframe['easing'] = type === 'hold' && holdSide !== 'right' ? { type, holdSide: 'right' }
    : type === 'customBezier' && bezier ? { type, bezier: {
    cx1: 1 - bezier.cx2, cy1: 1 - bezier.cy2, cx2: 1 - bezier.cx1, cy2: 1 - bezier.cy1,
  } } : { type: type === 'easeIn' ? 'easeOut' as const : type === 'easeOut' ? 'easeIn' as const : type }
  const { tangentMode: _mode, segmentModifiers: _modifiers, ...key } = at
  return { ...key, easing, ...(former.tangentMode && { tangentMode: former.tangentMode }),
    ...(former.segmentModifiers && { segmentModifiers: former.segmentModifiers }) }
}

/** Split at the exact pause time before holding the sampled value.
 * Source-side warps and modifiers depend on unshifted times and cannot retain their shape with this operation. */
function splitForHold(track: Track, timeMs: number, nextId: () => string): Track {
  if (!track.keyframes.length || !isScalarNumericTrack(track) || track.timeWarp || track.easeCurve || track.multiplierCurve
    || track.modifiers?.some(modifier => modifier.enabled) || track.keyframes.some(key => key.segmentModifiers?.some(modifier => modifier.enabled))
    || track.outOfRange && (track.outOfRange.before !== 'constant' || track.outOfRange.after !== 'constant'
      || track.outOfRange.rangeStartMs !== undefined || track.outOfRange.rangeEndMs !== undefined)) {
    throw new Error('Insert Hold needs an ordinary scalar keyframe channel. Bake signal edits and recouple controller ranges first.')
  }
  if (track.keyframes.some(key => sameKeyTime(key.timeMs, timeMs))) return track
  const split = insertCurveKeyframe(track, timeMs, nextId, { roundTimeMs: false, exactTimeTolerance: true })
  if (!split.ok) throw new Error(split.reason)
  return split.track
}

function checkedTracks(scene: ChronoScene, timeline: Timeline, targets: readonly string[], options: KeyframeBatchOptions): Track[] {
  const unique = new Set(targets), tracks = timeline.tracks.filter(track => unique.has(track.target))
  if (!tracks.length || tracks.length !== unique.size) throw new Error('Select existing editable channels.')
  for (const track of tracks) {
    assertTimelineEditTarget(scene, timeline.id, track.target, options.context)
    const parsed = parseTrackTarget(track.target)
    const owner = parsed?.entityType === 'layer' && scene.layers.find(layer => layer.id === parsed.entityId)
    if (owner && (owner.locked || owner.frozen)) throw new Error('Unfreeze or unlock the selected channels before editing.')
    if (track.controller && track.controller.type !== 'keyframe') throw new Error('Bake procedural channels before editing their key timing.')
  }
  return tracks
}

function mapClipboard(tracks: readonly Track[], clipboard: DopeTimeClipboard): Map<string, ClipboardTrack> {
  if (tracks.length !== clipboard.tracks.length) throw new Error('Select as many compatible channels as were copied.')
  const remaining = [...clipboard.tracks], sources = new Map<string, ClipboardTrack>()
  for (const track of tracks) {
    const exact = remaining.findIndex(entry => entry.target === track.target && entry.signature === trackSignature(track))
    if (exact >= 0) sources.set(track.target, remaining.splice(exact, 1)[0])
  }
  for (const track of tracks) if (!sources.has(track.target)) {
    const matches = remaining.filter(entry => entry.signature === trackSignature(track))
    if (matches.length !== 1) throw new Error('Copied time requires a unique matching channel with the same property and value type.')
    const source = matches[0]
    remaining.splice(remaining.indexOf(source), 1); sources.set(track.target, source)
  }
  return sources
}

/** Prepare one local-timeline edit against a source snapshot. All deletes, remaps and insertions
 *  are validated before publication. Existing key IDs, times and source metadata restore on Undo. */
export function prepareDopeSheetEdit(scene: ChronoScene, timelineId: string, targets: readonly string[], edit: DopeSheetEdit,
  options: KeyframeBatchOptions = {}, nextId: () => string = () => crypto.randomUUID()):
  { command: EditorCommand; selected: ReadonlySet<string> } | null {
  const timeline = scene.timelines.find(item => item.id === timelineId)
  if (!timeline) throw new Error('Choose an active timeline.')
  const tracks = checkedTracks(scene, timeline, targets, options)
  const range = 'range' in edit ? timeRange(edit.range, timeline.durationMs, edit.kind === 'paste-time') : undefined
  const duration = range ? range.endMs - range.startMs : 0
  const clipboard = edit.kind === 'paste-time' ? mapClipboard(tracks, edit.clipboard) : undefined
  const moves: KeyTimeMove[] = [], insertions: KeyInsertion[] = [], changes = new Map<string, Track>()
  const stepMs = 'snapStepMs' in edit && edit.kind !== 'align' ? edit.snapStepMs ?? 0 : 0
  const snap = (timeMs: number) => Number.isFinite(stepMs) && stepMs > 0 ? Math.round(timeMs / stepMs) * stepMs : timeMs
  const softMove = edit.kind === 'move' ? edit.softMove : undefined
  if (softMove && (!Number.isFinite(softMove.radiusMs) || softMove.radiusMs <= 0 || !Number.isFinite(softMove.falloff) || softMove.falloff <= 0)) {
    throw new Error('Soft Selection needs a positive, finite range and falloff.')
  }
  const selected = 'keys' in edit ? new Set(edit.keys) : new Set<string>()
  const copies: NonNullable<NonNullable<EditorCommand['authoring']>['copies']>[number][] = []
  if (edit.kind === 'scale-time' && (!Number.isFinite(edit.factor) || edit.factor <= 0)) throw new Error('Scale Time needs a positive factor.')
  if ('amount' in edit && !Number.isFinite(edit.amount)) throw new Error('Timing offset or factor must be finite.')
  const move = (track: Track, key: Keyframe, toMs: number) => {
    if (!sameKeyTime(key.timeMs, toMs)) moves.push({ timelineId, target: track.target, kfId: key.id, fromMs: key.timeMs, toMs })
  }
  const insert = (track: Track, key: Keyframe, toMs: number, from?: { timelineId: string; target: string }) => {
    const kf = { ...structuredClone(key), id: nextId(), timeMs: toMs }
    insertions.push({ timelineId, target: track.target, kf }); selected.add(kf.id)
    if (from) copies.push({ from: ['key', from.timelineId, from.target, key.id], to: ['key', timelineId, track.target, kf.id] })
  }

  for (const track of tracks) {
    const keys = [...track.keyframes].sort(compareKeyTime)
    const target = track.target
    if ('keys' in edit) {
      const picked = keys.filter(key => edit.keys.has(key.id))
      if (!picked.length) continue
      if (edit.kind === 'delete-keys') {
        changes.set(target, { ...track, keyframes: track.keyframes.filter(key => !edit.keys.has(key.id)) })
        picked.forEach(key => selected.delete(key.id))
        continue
      }
      const first = picked[0].timeMs, last = picked.at(-1)!.timeMs
      if (softMove) {
        // Ordered keys let us find the closest selected key in one pass.
        let neighbor = 0
        const distance = (key: Keyframe, index: number) => Math.abs(key.timeMs - picked[index].timeMs)
        for (const key of keys) {
          while (neighbor + 1 < picked.length && distance(key, neighbor + 1) <= distance(key, neighbor)) neighbor++
          const ratio = distance(key, neighbor) / softMove.radiusMs
          if (ratio < 1) move(track, key, snap(key.timeMs + edit.amount * (1 - ratio) ** softMove.falloff))
        }
      } else if (edit.kind === 'duplicate') {
        picked.forEach(key => { selected.delete(key.id); insert(track, key, snap(key.timeMs + edit.amount), { timelineId, target }) })
      } else if (edit.kind === 'slide') {
        keys.filter(key => edit.amount >= 0 ? key.timeMs >= first : key.timeMs <= last)
          .forEach(key => move(track, key, snap(key.timeMs + edit.amount)))
      } else {
        picked.forEach(key => move(track, key, snap(edit.kind === 'scale-keys'
          ? edit.pivotMs + (key.timeMs - edit.pivotMs) * edit.amount
          : key.timeMs + (edit.kind === 'align' ? edit.pivotMs - first : edit.amount))))
      }
      continue
    }
    if (edit.kind === 'add-key') {
      const at = boundedKeyTime(edit.timeMs, timeline.durationMs)
      if (keys.some(key => sameKeyTime(key.timeMs, at))) throw new Error('A key already exists at the playhead.')
      if (isScalarNumericTrack(track)) {
        const result = insertCurveKeyframe(track, at, nextId, { roundTimeMs: false })
        if (!result.ok) throw new Error(result.reason)
        result.insertedIds.forEach(id => selected.add(id)); changes.set(target, result.track)
      } else {
        const value = evaluateTrack(track, at)
        if (value === null) throw new Error('Set an initial key from the property inspector.')
        insert(track, { id: '', value, timeMs: at, easing: { type: 'linear' } }, at)
      }
      continue
    }
    if (edit.kind === 'recouple-range' || edit.kind === 'position-range') {
      const positioned = withPositionedRange(track, edit.kind === 'position-range' ? range : undefined)
      if (positioned !== track) changes.set(target, positioned)
      continue
    }
    if (!range) continue
    const { startMs, endMs } = range
    if (edit.kind === 'move-range') {
      if (keys.length < 2 || sameKeyTime(keys[0].timeMs, keys.at(-1)!.timeMs)) throw new Error('Range scaling needs two distinct key times.')
      const first = keys[0].timeMs, span = keys.at(-1)!.timeMs - first
      keys.forEach(key => move(track, key, startMs + (key.timeMs - first) * duration / span))
      const coupled = withPositionedRange(track)
      if (coupled !== track) changes.set(target, coupled)
    } else if (edit.kind === 'insert-time') {
      keys.filter(key => key.timeMs >= startMs || sameKeyTime(key.timeMs, startMs)).forEach(key => move(track, key, key.timeMs + duration))
    } else if (edit.kind === 'insert-hold') {
      const split = splitForHold(track, startMs, nextId)
      if (split !== track) changes.set(target, split)
      const anchor = split.keyframes.find(key => sameKeyTime(key.timeMs, startMs))!
      split.keyframes.filter(key => key === anchor || key.timeMs > startMs)
        .forEach(key => move(track, key, key.timeMs + duration))
      insert(track, { ...anchor, easing: { type: 'hold' }, tangentMode: 'broken' }, startMs)
    } else if (edit.kind === 'delete-time') {
      const keep = keys.filter(key => !contains(range, key.timeMs))
      if (keep.length !== keys.length) changes.set(target, { ...track, keyframes: keep })
      keep.filter(key => key.timeMs >= endMs).forEach(key => move(track, key, key.timeMs - duration))
    } else if (edit.kind === 'scale-time') {
      keys.forEach(key => {
        if (contains(range, key.timeMs)) move(track, key, startMs + (key.timeMs - startMs) * edit.factor)
        else if (key.timeMs > endMs) move(track, key, key.timeMs + (edit.factor - 1) * duration)
      })
    } else if (edit.kind === 'reverse-time') {
      const inside = keys.filter(key => contains(range, key.timeMs))
      if (inside.length > 1) {
        const reflected = new Map(inside.map((key, i) => [key.id, reflectSegment(key, inside[i - 1] ?? inside.at(-1)!)]))
        changes.set(target, { ...track, keyframes: track.keyframes.map(key => reflected.get(key.id) ?? key) })
      }
      inside.forEach(key => move(track, key, startMs + endMs - key.timeMs))
    } else if (edit.kind === 'paste-time') {
      const source = clipboard!.get(target)!
      const keep = duration === 0 ? keys : keys.filter(key => key.timeMs < startMs || key.timeMs >= endMs)
      const after = (key: Keyframe) => key.timeMs >= endMs
      const first = source.keys[0]?.value, last = source.keys.at(-1)?.value
      const anchor = edit.relative ? evaluateNumericTrack(track, startMs) : null
      if (edit.relative && (!isScalarNumericTrack(track) || anchor === null || typeof first !== 'number' || typeof last !== 'number')) throw new Error('Relative Paste Time needs sampled scalar channels with copied keys.')
      const delta = typeof last === 'number' && typeof first === 'number' && edit.relative ? last - first : 0
      if (keep.length !== keys.length || delta) changes.set(target, { ...track,
        keyframes: keep.map(key => delta && after(key) && typeof key.value === 'number' ? { ...key, value: key.value + delta } : key) })
      keep.filter(after).forEach(key => move(track, key, key.timeMs + edit.clipboard.durationMs - duration))
      source.keys.forEach(key => insert(track, anchor !== null && typeof key.value === 'number' && typeof first === 'number'
        ? { ...key, value: anchor + key.value - first } : key, startMs + key.timeMs,
      { timelineId: edit.clipboard.timelineId, target: source.target }))
    }
  }

  if (!moves.length && !insertions.length && !changes.size) return null
  const replace = (base: ChronoScene, selectedTracks: readonly Track[]) => {
    const byTarget = new Map(selectedTracks.map(track => [track.target, track]))
    return { ...base, timelines: base.timelines.map(item => item.id !== timelineId ? item : {
      ...item, tracks: item.tracks.map(track => byTarget.get(track.target) ?? track),
    }) }
  }
  const staged = replace(scene, Array.from(changes.values()))
  const edited = applyKeyframeBatch(staged, { moves, insertions }, options)
  const affected = new Set([...moves.map(item => item.target), ...insertions.map(item => item.target), ...Array.from(changes.keys())])
  const before = timeline.tracks.filter(track => affected.has(track.target))
  const after = edited.timelines.find(item => item.id === timelineId)!.tracks.filter(track => affected.has(track.target))
  const label = edit.kind.replaceAll('-', ' ').replace(/^./, first => first.toUpperCase())
  return { selected, command: {
    label,
    execute: base => {
      const live = base.timelines.find(item => item.id === timelineId)
      if (!live || live.durationMs !== timeline.durationMs || before.some(track => !live.tracks.includes(track))) throw new Error('The selected timeline changed. Repeat the edit.')
      checkedTracks(base, live, Array.from(affected), options)
      return replace(base, after)
    },
    undo: base => replace(base, before),
    ...(copies.length && { authoring: { copies } }),
  } }
}
