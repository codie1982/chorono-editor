import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { makeAddKfCmd, makeDeleteKfCmd, makeMoveKfCmd, makeUpdateEasingCmd, makeUpdateKfValueCmd } from '../../editor/commands-keyframe'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import { initHistory, pushHistory, undoHistory, redoHistory } from '../../editor/history'
import { makeCurveKeyframeChangesCmd } from '../curveEditing'
import type { Keyframe } from '../../types'

describe.each([
  ['opacity', 0.5, 0], ['transform.x', 0, -250], ['transform.rotationDeg', -90, 360],
  ['transform.scaleX', 1, -1], ['transform.y', 1.75, 12.125],
] as const)('portable %s track edits', (path, value, next) => {
  const target = 'layers.box.' + path
  const key: Keyframe = { id: 'a', timeMs: 100, value, easing: { type: 'linear' } }
  const end = { ...key, id: 'b', timeMs: 500 }
  const inserted = { ...key, id: 'fresh', timeMs: 200, value: next }
  const moved = { ...key, timeMs: 320.25, value: next }
  const timeline = { ...newTimeline(), id: 'tl', tracks: [{ target, keyframes: [key, end] }] }
  const source = { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'box' }],
    timelines: [timeline, { ...structuredClone(timeline), id: 'other' }] }
  const operations = [
    ['remove', () => makeDeleteKfCmd('tl', target, key), [end]],
    ['move', () => makeMoveKfCmd('tl', target, 'a', 100, 215), [{ ...key, timeMs: 215 }, end]],
    ['insert', () => makeAddKfCmd('tl', target, inserted), [key, inserted, end]],
    ['replace value', () => makeUpdateKfValueCmd('tl', target, 'a', value, next), [{ ...key, value: next }, end]],
    ['hold', () => makeUpdateEasingCmd('tl', target, 'a', key.easing!, { type: 'hold' }), [{ ...key, easing: { type: 'hold' } }, end]],
    ['drag', () => makeCurveKeyframeChangesCmd(source, 'tl', [{ target, keyframe: moved }]), [moved, end]],
    ['copy', () => makeCurveKeyframeChangesCmd(source, 'tl', [{ target, keyframe: inserted, duplicate: true }]), [key, inserted, end]],
    ['swap', () => makeCurveKeyframeChangesCmd(source, 'tl', [
      { target, keyframe: { ...key, timeMs: 500 } }, { target, keyframe: { ...end, timeMs: 100 } },
    ]), [{ ...end, timeMs: 100 }, { ...key, timeMs: 500 }]],
  ] as const
  for (const [name, command, expected] of operations) it('round trips ' + name + ' as one reversible edit', () => {
    const before = structuredClone(source)
    const result = command().execute(source)
    expect(source).toEqual(before)
    const saved = makeSessionProject(pushHistory(initHistory(source), result), 'edit')
    const { history } = readSessionProject(JSON.parse(JSON.stringify(saved)))
    expect(history.present.timelines[0].tracks[0].keyframes).toEqual(expected)
    expect(history.present.timelines[1]).toEqual(before.timelines[1])
    expect(history.past).toHaveLength(1)
    expect(undoHistory(history).present).toEqual(source)
    expect(redoHistory(undoHistory(history)).present).toEqual(result)
  })
})
