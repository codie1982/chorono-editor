import type { TimelineAuthoringContext } from './authoring/TimelineAuthoringContext'
import { assertTimelineEditTarget } from './authoring/timelinePropertyScope'
import { applyKeyframeBatch, type KeyframeBatchOptions } from './authoring/keyframeBatch'
import type { ChronoScene, Keyframe, Track, EasingDefinition } from '../types'
import type { EditorCommand } from '../editor/commands-keyframe'
import type { BezierTuple } from '../animation/timeWarp/types'
import { solveBezierParameter } from '../animation/bezierEasing'
import { KEY_TIME_EPSILON_MS } from './authoring/keyTimePolicy'
import { snapValue, type CurveViewport } from './curveMath'

export interface CurveKeyframeChange {
  target: string
  keyframe: Keyframe
  duplicate?: boolean
}

export function curveDragTimeLimits(times: number[], durationMs: number): { min: number; max: number } | null {
  if (!times.length || !Number.isFinite(durationMs) || durationMs < 0
      || times.some(time => !Number.isFinite(time) || time < 0 || time > durationMs)) return null
  return { min: -Math.min(...times), max: durationMs - Math.max(...times) }
}

export function applyCurveKeyframeChanges(scene: ChronoScene, timelineId: string, changes: CurveKeyframeChange[]): ChronoScene {
  return { ...scene, timelines: scene.timelines.map(timeline => timeline.id !== timelineId ? timeline : {
    ...timeline, tracks: timeline.tracks.map(track => {
      const edits = changes.filter(change => change.target === track.target)
      if (!edits.length) return track
      const replacements = new Map(edits.filter(edit => !edit.duplicate).map(edit => [edit.keyframe.id, edit.keyframe]))
      return { ...track, keyframes: [
        ...track.keyframes.map(key => replacements.get(key.id) ?? key),
        ...edits.filter(edit => edit.duplicate).map(edit => edit.keyframe),
      ].sort((a, b) => a.timeMs - b.timeMs) }
    }),
  }) }
}

/** Both drag axes (and duplication) commit together as one reversible edit. */
export function makeCurveKeyframeChangesCmd(base: ChronoScene, timelineId: string, changes: CurveKeyframeChange[], options: KeyframeBatchOptions = {}): EditorCommand {
  const targets = new Set(changes.map(change => change.target))
  const before = base.timelines.find(timeline => timeline.id === timelineId)?.tracks.filter(track => targets.has(track.target)) ?? []
  const timed = validateCurveTiming(base, timelineId, changes, options)
  const after = applyCurveKeyframeChanges(timed, timelineId, changes.filter(change => !change.duplicate).concat(changes.filter(change => change.duplicate).map(change => ({ ...change, duplicate: false })))).timelines.find(timeline => timeline.id === timelineId)?.tracks ?? []
  const replace = (scene: ChronoScene, snapshots: Track[]) => ({ ...scene, timelines: scene.timelines.map(timeline => timeline.id !== timelineId ? timeline : {
    ...timeline, tracks: timeline.tracks.map(track => {
      if (!targets.has(track.target)) return track
      const snapshot = snapshots.find(item => item.target === track.target)
      return snapshot ? { ...track, keyframes: snapshot.keyframes } : track
    }),
  }) })
  return { label: changes.some(change => change.duplicate) ? 'Duplicate Curve Keyframes' : 'Edit Curve Keyframes',
    execute: scene => {
      validateCurveTiming(scene, timelineId, changes, options)
      return replace(scene, after)
    }, undo: scene => replace(scene, before) }
}

/** Validate curve timing with the same simultaneous source-edit policy as
 * Timeline/Dope Sheet, including explicit overwrite and finite local bounds. */
export function curveChangesCollide(base: ChronoScene, timelineId: string, changes: CurveKeyframeChange[], options: KeyframeBatchOptions = {}): boolean {
  try { validateCurveTiming(base, timelineId, changes, options); return false } catch { return true }
}

/** Value edits preserve full key payload; this adapter validates time/identity
 * without applying those values to another channel or dimension. */
function validateCurveTiming(base: ChronoScene, timelineId: string, changes: CurveKeyframeChange[], options: KeyframeBatchOptions): ChronoScene {
  const tracks = new Map(base.timelines.find(timeline => timeline.id === timelineId)?.tracks.map(track => [track.target, track]))
  return applyKeyframeBatch(base, {
    moves: changes.filter(change => !change.duplicate).map(change => ({ timelineId, target: change.target,
      kfId: change.keyframe.id, fromMs: tracks.get(change.target)?.keyframes.find(key => key.id === change.keyframe.id)?.timeMs ?? NaN, toMs: change.keyframe.timeMs })),
    insertions: changes.filter(change => change.duplicate).map(change => ({ timelineId, target: change.target, kf: change.keyframe })),
  }, options)
}

/** Use the captured track viewport and pointer delta, preserving the grab offset. */
export function curveDragPosition(
  viewport: CurveViewport, target: string, startMs: number, startValue: number,
  dx: number, dy: number, lock: 'x' | 'y' | null, bypassSnap: boolean,
): { ms: number; value: number } {
  const ms = lock === 'y' ? startMs : Math.max(0, startMs + dx / Math.max(1, viewport.widthPx) * (viewport.endMs - viewport.startMs))
  let value = lock === 'x' ? startValue : startValue - dy / Math.max(1, viewport.heightPx) * (viewport.range.max - viewport.range.min)
  if (lock !== 'x' && !bypassSnap) value = snapValue(target, value, viewport).value
  return { ms, value }
}

type InsertionResult = { ok: true; track: Track; insertedIds: string[]; message?: string }
  | { ok: false; reason: string; existingId?: string }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const pointLerp = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) })

function splitSegment(a: Keyframe, b: Keyframe, ms: number, id: string): { leading: Keyframe; inserted: Keyframe } | null {
  const t = (ms - a.timeMs) / (b.timeMs - a.timeMs)
  const vA = a.value as number, vB = b.value as number
  const type = a.tangentMode === 'linear' ? 'linear' : a.easing?.type ?? 'linear'
  const make = (value: number, easing: EasingDefinition) => ({ id, timeMs: ms, value, easing, tangentMode: 'broken' as const })
  if (type === 'hold') {
    // A right hold has a jump just after a; its inserted key samples the trailing value.
    return { leading: a, inserted: make(a.easing.holdSide === 'right' ? vB : vA, { type: 'hold' }) }
  }
  if (type === 'linear' || vA === vB) return { leading: { ...a, easing: { type: 'linear' } }, inserted: make(lerp(vA, vB, t), { type: 'linear' }) }
  const bezier: BezierTuple | undefined = type === 'easeIn' ? { cx1: 1 / 3, cy1: 0, cx2: 2 / 3, cy2: 0 }
    : type === 'easeOut' ? { cx1: 1 / 3, cy1: 1, cx2: 2 / 3, cy2: 1 }
    : type === 'customBezier' ? a.easing.bezier : undefined
  if (!bezier) return null
  const u = solveBezierParameter(bezier.cx1, bezier.cx2, t)
  const p0 = { x: 0, y: 0 }, p1 = { x: bezier.cx1, y: bezier.cy1 }, p2 = { x: bezier.cx2, y: bezier.cy2 }, p3 = { x: 1, y: 1 }
  const p01 = pointLerp(p0, p1, u), p12 = pointLerp(p1, p2, u), p23 = pointLerp(p2, p3, u)
  const p012 = pointLerp(p01, p12, u), p123 = pointLerp(p12, p23, u), mid = pointLerp(p012, p123, u)
  // Equal endpoint values cannot encode an intervening overshoot using an
  // easing-only keyframe model. Refuse instead of silently flattening it.
  if (Math.abs(mid.y) < 1e-12 || Math.abs(1 - mid.y) < 1e-12) return null
  const left: BezierTuple = { cx1: p01.x / mid.x, cy1: p01.y / mid.y, cx2: p012.x / mid.x, cy2: p012.y / mid.y }
  const right: BezierTuple = { cx1: (p123.x - mid.x) / (1 - mid.x), cy1: (p123.y - mid.y) / (1 - mid.y), cx2: (p23.x - mid.x) / (1 - mid.x), cy2: (p23.y - mid.y) / (1 - mid.y) }
  return { leading: { ...a, easing: { type: 'customBezier', bezier: left } }, inserted: make(lerp(vA, vB, mid.y), { type: 'customBezier', bezier: right }) }
}

/** Split the underlying easing, rather than writing an already-modified
 * evaluated value back into its input. Unsupported pipelines remain untouched.
 * roundTimeMs defaults to true for existing curve UI callers. Exact-time
 * authoring may set it false; near-key/support-key collisions still refuse
 * insertion rather than shifting or replacing an existing key. idForTime may
 * reserve stable IDs for repeated previews; it receives each actual inserted
 * time, including an easing midpoint. Without it, nextId retains ownership.
 * Exact source commands can use the authored time epsilon instead of the legacy 1 ms proximity threshold. */
export function insertCurveKeyframe(track: Track, timeMs: number, nextId: () => string,
  options: { roundTimeMs?: boolean; idForTime?: (timeMs: number) => string; exactTimeTolerance?: boolean } = {}): InsertionResult {
  if (!Number.isFinite(timeMs)) return { ok: false, reason: 'Keyframe time must be finite.' }
  if (track.controller && track.controller.type !== 'keyframe') return { ok: false, reason: 'Bake the procedural controller before inserting a curve keyframe.' }
  if (track.easeCurve || track.timeWarp || track.multiplierCurve || track.modifiers?.some(mod => mod.enabled)
      || track.keyframes.some(key => key.segmentModifiers?.some(mod => mod.enabled))) {
    return { ok: false, reason: 'Bake modifiers and time remapping before inserting a curve keyframe; their evaluated output cannot safely become a new input key.' }
  }
  const keys = [...track.keyframes].sort((a, b) => a.timeMs - b.timeMs)
  if (!keys.length || keys.some(key => typeof key.value !== 'number' || !Number.isFinite(key.value))) return { ok: false, reason: 'This curve has no numeric keyframes to split.' }
  const ms = Math.max(0, options.roundTimeMs === false ? timeMs : Math.round(timeMs))
  const tolerance = options.exactTimeTolerance ? KEY_TIME_EPSILON_MS : 1
  const existing = keys.find(key => Math.abs(key.timeMs - ms) <= tolerance)
  if (existing) return { ok: false, reason: 'A keyframe already exists at this time.', existingId: existing.id }
  const index = keys.findIndex(key => key.timeMs > ms)
  if (index === 0 || index === -1) {
    if ([track.outOfRange?.before, track.outOfRange?.after].some(mode => mode && mode !== 'constant')) {
      return { ok: false, reason: 'Insert inside the keyed range to preserve out-of-range repetition.' }
    }
    const value = (index === 0 ? keys[0] : keys[keys.length - 1]).value
    const key: Keyframe = { id: options.idForTime?.(ms) ?? nextId(), timeMs: ms, value, easing: { type: 'linear' } }
    return { ok: true, track: { ...track, keyframes: [...keys, key].sort((a, b) => a.timeMs - b.timeMs) }, insertedIds: [key.id] }
  }
  let a = keys[index - 1], b = keys[index]
  const insertedIds: string[] = []
  if (a.easing?.type === 'easeInOut' && a.tangentMode !== 'linear' && a.value !== b.value) {
    // The built-in Ease In Out is two cubic polynomials. Keep its exact
    // midpoint as a support key before splitting either half.
    const midpoint = (a.timeMs + b.timeMs) / 2
    const mid: Keyframe = { id: options.idForTime?.(midpoint) ?? nextId(), timeMs: midpoint, value: ((a.value as number) + (b.value as number)) / 2, easing: { type: 'easeOut' }, tangentMode: 'broken' }
    a = { ...a, easing: { type: 'easeIn' } }
    keys[index - 1] = a
    keys.splice(index, 0, mid)
    insertedIds.push(mid.id)
    if (options.roundTimeMs === false ? ms === midpoint : Math.abs(ms - midpoint) <= tolerance) return { ok: true, track: { ...track, keyframes: keys }, insertedIds }
    if (options.roundTimeMs === false && Math.abs(ms - midpoint) <= tolerance) {
      return { ok: false, reason: 'An easing support key would collide with this exact time. Insert at the segment midpoint or choose a time farther away.' }
    }
    if (ms < midpoint) b = mid
    else a = mid
  }
  const split = splitSegment(a, b, ms, options.idForTime?.(ms) ?? nextId())
  if (!split) return { ok: false, reason: 'This easing cannot be split here without changing its shape. Choose another time or bake the curve first.' }
  const result = keys.map(key => key.id === a.id ? split.leading : key)
  result.push(split.inserted)
  insertedIds.push(split.inserted.id)
  return { ok: true, track: { ...track, keyframes: result.sort((x, y) => x.timeMs - y.timeMs) }, insertedIds,
    ...(insertedIds.length > 1 ? { message: 'Added an easing midpoint as well to preserve the Ease In Out curve.' } : {}) }
}

/** Exact split-key replacement; forward scope is validated while inverse data
 * restores the original keys verbatim. The optional context belongs to a host. */
export function makeReplaceCurveKeysCmd(timelineId: string, before: Track, after: Track, context?: TimelineAuthoringContext): EditorCommand {
  const replace = (scene: ChronoScene, keys: Keyframe[]) => ({ ...scene, timelines: scene.timelines.map(timeline => timeline.id !== timelineId ? timeline : {
    ...timeline, tracks: timeline.tracks.map(track => track.target !== before.target ? track : { ...track, keyframes: keys }),
  }) })
  return { label: 'Insert Curve Keyframe', execute: scene => { assertTimelineEditTarget(scene, timelineId, before.target, context); return replace(scene, after.keyframes) }, undo: scene => replace(scene, before.keyframes) }
}
