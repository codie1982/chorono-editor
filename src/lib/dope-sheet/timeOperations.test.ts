import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '../defaults'
import type { ChronoScene, Keyframe, Timeline, Track } from '../types'
import { makeAddMarkerCmd, makeUpdateMarkerCmd } from '../editor/commands-timeline'
import { ModelClipDraft } from '../editor/detail/ModelClipDraft'
import { clipAcceptanceScene } from '../model3d/__tests__/clipAcceptanceScene'
import { contentTimelineContext } from '../timeline/authoring/TimelineAuthoringContext'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../render/prepareRenderFrame'
import '../registry/bootstrap'
import { insertCurveKeyframe } from '../timeline/curveEditing'
import { evaluateNumericTrack } from '../evaluator'
import { copyDopeTime, dopeTrackRange, keysInDopeTimeRange, prepareDopeSheetEdit, type DopeSheetEdit } from './timeOperations'

const camera = 'layers.camera.transform.x', head = 'layers.head.transform.x'
const frame = (time: number) => time * 1000 / 24
const keys = (prefix: string, pairs: [number, number][]): Keyframe[] => pairs.map(([time, value], i) => ({
  id: prefix + i, timeMs: frame(time), value, easing: { type: 'linear' },
}))
const fixture = (): ChronoScene => {
  const scene = emptyScene()
  scene.layers = [{ ...newRectLayer(), id: 'camera' }, { ...newRectLayer(), id: 'head' }]
  scene.composition.frameRate = 24
  const tracks: Track[] = [
    { target: camera, keyframes: keys('camera', [[0, 35], [6, 47.5], [24, 85], [36, 85]]) },
    { target: head, keyframes: keys('head', [[9, 5], [18, 10], [24, 6]]) },
  ]
  scene.timelines = [{ ...newTimeline(), id: 'shot', durationMs: frame(72), tracks, markers: [{ id: 'contact', timeMs: frame(24), label: 'Contact' }] }]
  return scene
}
const clip = (scene: ChronoScene): Timeline => scene.timelines[0]
const tracks = (scene: ChronoScene) => clip(scene).tracks
const timing = (track: Track) => track.keyframes.map(kf => Number((kf.timeMs / frame(1)).toFixed(4)))
const range = (start: number, end: number) => ({ startMs: frame(start), endMs: frame(end) })

/** Exercise exactly one command and compare restored source by value, including timing metadata. */
function edit(scene: ChronoScene, request: DopeSheetEdit, targets = [camera]) {
  let serial = 0
  const prepared = prepareDopeSheetEdit(scene, 'shot', targets, request, {}, () => `copy-${++serial}`)!
  const after = prepared.command.execute(scene)
  expect(prepared.command.undo(after)).toEqual(scene)
  return after
}

describe('Dope Sheet PDF timing fixtures', () => {
  it('ripples only selected channels and keeps notes outside property edits', () => {
    const scene = fixture(), after = edit(scene, { kind: 'insert-time', range: range(9, 15) })
    expect(timing(tracks(after)[0])).toEqual([0, 6, 30, 42])
    expect(tracks(after)[1]).toBe(tracks(scene)[1])
    expect(clip(after).markers).toBe(clip(scene).markers)
    expect(evaluateNumericTrack(tracks(after)[0], frame(15))).toBeCloseTo(61.5625)
  })

  it('inserts a six-frame pause at the exact sampled value and shifts the original continuation', () => {
    const scene = fixture(), original = tracks(scene)[0]
    original.keyframes[1].easing = { type: 'customBezier', bezier: { cx1: .25, cy1: .1, cx2: .75, cy2: .9 } }
    const held = edit(scene, { kind: 'insert-hold', range: range(9, 15) })
    const result = tracks(held)[0], atStart = evaluateNumericTrack(original, frame(9))!
    expect(timing(result)).toEqual([0, 6, 9, 15, 30, 42])
    for (const time of [0, 5, 6, 8.9, 9]) {
      expect(evaluateNumericTrack(result, frame(time))).toBeCloseTo(evaluateNumericTrack(original, frame(time))!, 8)
    }
    for (const time of [9.0001, 12, 14.99999, 15]) expect(evaluateNumericTrack(result, frame(time))).toBeCloseTo(atStart, 8)
    for (const time of [15.1, 18, 25, 30, 40, 42]) {
      expect(evaluateNumericTrack(result, frame(time))).toBeCloseTo(evaluateNumericTrack(original, frame(time - 6))!, 8)
    }
    expect(tracks(held)[1]).toBe(tracks(scene)[1])

    const existing = edit(scene, { kind: 'insert-hold', range: range(6, 12) })
    expect(tracks(existing)[0].keyframes.find(key => key.id === 'camera1')?.timeMs).toBe(frame(12))
    expect(() => prepareDopeSheetEdit(scene, 'shot', [camera], { kind: 'insert-hold', range: range(9, 60) })).toThrow(/within this timeline/)
  })

  it('subtracts an empty time block and scales the right tail along with the target span', () => {
    const scene = fixture()
    expect(keysInDopeTimeRange([tracks(scene)[0]], range(8, 16)).size).toBe(0)
    expect(timing(tracks(edit(scene, { kind: 'delete-time', range: range(8, 16) }))[0])).toEqual([0, 6, 16, 28])
    const scaled = edit(scene, { kind: 'scale-time', range: range(0, 24), factor: 1.5 })
    expect(timing(tracks(scaled)[0])).toEqual([0, 9, 36, 48])
    expect(tracks(scaled)[0].keyframes.map(key => key.value)).toEqual([35, 47.5, 85, 85])
  })

  it('reflects normalized segment easing during reverse, including exact boundary values and stable identities', () => {
    const source = fixture(), old = tracks(source)[0]
    old.keyframes[0] = { ...old.keyframes[0], easing: { type: 'easeIn' } }
    old.keyframes[1] = { ...old.keyframes[1], easing: { type: 'customBezier', bezier: { cx1: .25, cy1: .125, cx2: .75, cy2: .5 } } }
    const operation = { kind: 'reverse-time' as const, range: range(0, 24) }
    const reversed = edit(source, operation), track = tracks(reversed)[0]
    expect(timing(track)).toEqual([0, 18, 24, 36])
    expect(track.keyframes.map(key => [key.id, key.value])).toEqual([['camera2', 85], ['camera1', 47.5], ['camera0', 35], ['camera3', 85]])
    for (const point of [0, .5, 3, 12, 17.5, 18, 21.2, 24]) {
      expect(evaluateNumericTrack(track, frame(point))).toBeCloseTo(evaluateNumericTrack(old, frame(24 - point))!, 8)
    }
    expect(edit(reversed, operation)).toEqual(source)
  })

  it('aligns channels to exact playhead times and slides adjacent keys in the drag direction', () => {
    const scene = fixture(), selection = new Set(['camera1', 'camera2', 'head0', 'head1'])
    const aligned = edit(scene, { kind: 'align', keys: selection, amount: 0, pivotMs: frame(12.25) }, [camera, head])
    expect(timing(tracks(aligned)[0])).toEqual([0, 12.25, 30.25, 36])
    expect(timing(tracks(aligned)[1])).toEqual([12.25, 21.25, 24])
    const slid = edit(scene, { kind: 'slide', keys: new Set(['camera1']), amount: frame(3), pivotMs: 0 })
    expect(timing(tracks(slid)[0])).toEqual([0, 9, 27, 39])
  })

  it('pastes an independent relative time block and carries net change to subsequent target keys', () => {
    const scene = fixture(), [source, target] = tracks(scene)
    source.keyframes = keys('a', [[0, 35], [8, 50], [16, 65]])
    target.keyframes = keys('b', [[0, 55], [40, 70]])
    const clipboard = copyDopeTime(clip(scene), [source], range(0, 16))
    const pasted = edit(scene, { kind: 'paste-time', range: range(0, 8), clipboard, relative: true }, [head])
    expect(timing(tracks(pasted)[1])).toEqual([0, 8, 16, 48])
    expect(tracks(pasted)[1].keyframes.map(key => key.value)).toEqual([55, 70, 85, 100])
    const excludeEnd = copyDopeTime(clip(scene), [source], { ...range(0, 16), excludeEnd: true })
    expect(excludeEnd.tracks[0].keys.map(key => key.value)).toEqual([35, 50])
    expect(excludeEnd.durationMs).toBe(frame(16))
  })

  it('reflects a Hold on its exact boundary and open segments, including curve splitting', () => {
    const scene = fixture(), source = tracks(scene)[0]
    source.keyframes[0].easing = { type: 'hold' }
    const request = { kind: 'reverse-time' as const, range: range(0, 24) }
    const reversed = edit(scene, request), reflected = tracks(reversed)[0]
    expect(reflected.keyframes[1].easing).toEqual({ type: 'hold', holdSide: 'right' })
    for (const at of [0, 1e-4, 749.9999, 750, 750.0001, 999.9999, 1000]) {
      expect(evaluateNumericTrack(reflected, at)).toBeCloseTo(evaluateNumericTrack(source, 1000 - at)!, 8)
    }
    const split = insertCurveKeyframe(reflected, 800, () => 'split', { roundTimeMs: false })
    expect(split.ok).toBe(true)
    if (split.ok) {
      for (const at of [750, 750.0001, 799.9999, 800, 900, 1000]) {
        expect(evaluateNumericTrack(split.track, at)).toBe(evaluateNumericTrack(reflected, at))
      }
    }
    expect(edit(reversed, request)).toEqual(scene)
  })

  it('moves one included reverse key without transferring unrelated segment settings', () => {
    const scene = fixture()
    const reversed = edit(scene, { kind: 'reverse-time', range: range(8, 31) })
    expect(timing(tracks(reversed)[0])).toEqual([0, 6, 15, 36])
    expect(tracks(reversed)[0].keyframes[2].easing).toEqual(tracks(scene)[0].keyframes[2].easing)
  })

  it('uses bounded time-only Soft Selection and rejects individual frame-snap collisions', () => {
    const scene = fixture()
    const softened = edit(scene, { kind: 'move', amount: frame(2), pivotMs: 0, keys: new Set(['camera1']),
      softMove: { radiusMs: frame(12), falloff: 2 } })
    expect(timing(tracks(softened)[0])).toEqual([.5, 8, 24, 36])
    const track = tracks(scene)[0]
    track.keyframes = keys('camera', [[3, 35], [4, 47.5]])
    expect(() => prepareDopeSheetEdit(scene, 'shot', [camera], { kind: 'scale-keys', amount: .2, pivotMs: 0,
      keys: new Set(['camera0', 'camera1']), snapStepMs: frame(1) })).toThrow(/share a time|already exists/)
  })

  it('positions and recouples range endpoints independently of key times', () => {
    const scene = fixture()
    const positioned = edit(scene, { kind: 'position-range', range: range(0, 48) })
    expect(dopeTrackRange(tracks(positioned)[0])).toEqual([0, frame(48)])
    expect(tracks(positioned)[0].keyframes).toBe(tracks(scene)[0].keyframes)
    const recoupled = edit(positioned, { kind: 'recouple-range' })
    expect(dopeTrackRange(tracks(recoupled)[0])).toEqual([0, frame(36)])
    expect(recoupled).toEqual(scene)
    const scaled = edit(scene, { kind: 'move-range', range: range(0, 72) })
    expect(timing(tracks(scaled)[0])).toEqual([0, 12, 48, 72])
  })

  it('round-trips private 3D clip ranges through project source and uses only the owning clip', () => {
    const scene = clipAcceptanceScene(), draft = new ModelClipDraft(scene, scene.layers[0])
    const local = draft.initial, timeline = local.timelines[0]
    const context = contentTimelineContext(local, draft.layer.id, timeline.id)
    const target = timeline.tracks[0].target
    const positioned = prepareDopeSheetEdit(local, timeline.id, [target], { kind: 'position-range',
      range: { startMs: 100, endMs: 800 } }, { context })!
    const edited = positioned.command.execute(local)
    const note = { id: 'cadence', label: 'Anticipation', timeMs: 104.25 }
    const noted = makeAddMarkerCmd(timeline.id, note).execute(edited)
    const update = makeUpdateMarkerCmd(timeline.id, note.id, note, { label: 'Contact', timeMs: 183.5 })
    const renamed = update.execute(noted), saved = draft.model(renamed)
    expect(update.undo(renamed)).toEqual(noted)
    expect(positioned.command.undo(edited)).toEqual(local)
    const reopened = parseSceneJson(JSON.stringify({ ...scene, layers: [{ ...scene.layers[0], model3d: saved }, ...scene.layers.slice(1)] }), true)
    expect(reopened.layers[0].model3d!.animation!.clips[0].tracks[0].outOfRange)
      .toMatchObject({ version: 2, rangeStartMs: 100, rangeEndMs: 800 })
    expect(reopened.layers[0].model3d!.animation!.clips[0].markers).toEqual([{ id: note.id, label: 'Contact', timeMs: 183.5 }])
    expect(prepareRenderFrame(reopened, 20).scene.layers[0].model3d!.rotation.y).toBeCloseTo(6)
    expect(reopened.timelines).toEqual(scene.timelines)
  })

  it('rejects collisions, stale track snapshots and out-of-bound ripple without partially modifying any target', () => {
    const scene = fixture(), before = JSON.stringify(scene)
    expect(() => prepareDopeSheetEdit(scene, 'shot', [camera, head], {
      kind: 'insert-time', range: range(0, 60),
    })).toThrow(/within this timeline/)
    expect(() => prepareDopeSheetEdit(scene, 'shot', [camera], {
      kind: 'move', amount: frame(6), keys: new Set(['camera0']), pivotMs: 0,
    })).toThrow(/already exists/)
    const prepared = prepareDopeSheetEdit(scene, 'shot', [camera], { kind: 'insert-time', range: range(9, 15) })!
    const stale = structuredClone(scene); tracks(stale)[0].keyframes[0].value = 42
    expect(() => prepared.command.execute(stale)).toThrow(/timeline changed/)
    expect(JSON.stringify(scene)).toBe(before)
  })
})
