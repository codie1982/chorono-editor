import { it, expect } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { runSafeScript } from '../sandbox'

it('pastes independent fractional keys across matching tracks and keeps custom tangents', async () => {
  const app = fakeEditor()
  const target = 'layers.box.transform.x'
  const easing = { type: 'customBezier' as const, bezier: { cx1: .1, cy1: .4, cx2: .8, cy2: .3 } }
  const keyframes = [10, 10.25].map((timeMs, value) => ({ id: 'key'+value, timeMs, value, easing, tangentMode: 'broken' as const }))
  const scene = { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'box' }], timelines: [
    { ...newTimeline(), id: 'a', tracks: [{ target, keyframes }] },
    { ...newTimeline(), id: 'b', tracks: [{ target, keyframes: [] }] },
  ] }
  const edit = { operation: 'paste', timeMs: 101.125, sourceTimelineId: 'a', keys: keyframes.map(k => ({ target, keyId: k.id })) }
  try {
    app.replaceDocument(scene)
    await app.call('edit_timeline_keys', { timelineId: 'b', edit })
    const pasted = app.host.editor.getScene().timelines[1].tracks[0].keyframes
    expect(pasted.map(k => k.timeMs)).toEqual([101.125,101.375])
    expect(pasted[0]).toMatchObject({ easing, tangentMode: 'broken' })
    expect(pasted[0].id).not.toBe('key0')
    await expect(app.call('edit_timeline_keys', { timelineId: 'b', edit })).rejects.toThrow(/already exists/)
    await app.call('undo')
    expect(app.host.editor.getScene()).toEqual(scene)
    const script = await runSafeScript("scene.timeline('b').editKeys(" + JSON.stringify(edit) + ")", scene)
    expect(script.scene.timelines[1].tracks[0].keyframes[1]).toMatchObject({ easing, timeMs: 101.375 })
  } finally { await app.close() }
})

it('edits individual items, preserves unrelated fields and refuses ambiguous and out-of-bounds edits', async () => {
  const app = fakeEditor()
  const marker = { id: 'other', label: 'Beat', timeMs: 10 }
  const scene = { ...emptyScene(), timelines: [{ ...newTimeline(), id: 't', durationMs: 500, markers: [marker] }] }
  const call = (edit: object) => app.call('edit_timeline_item', { timelineId: 't', edit })
  const timeline = () => app.host.editor.getScene().timelines[0]
  try {
    app.replaceDocument(scene)
    const entry = { kind: 'event', id: 'bang', name: 'Play', payload: { amount: 3 }, timeMs: 50, operation: 'add' }
    await call(entry)
    await expect(call(entry)).rejects.toThrow(/duplicate/)
    await call({ kind: 'event', operation: 'update', id: 'bang', timeMs: 125.25 })
    expect(timeline().events).toMatchObject([{ timeMs: 125.25, payload: entry.payload }])
    await call({ kind: 'marker', operation: 'add', id: 'point', timeMs: 10.5, label: 'Cut' })
    await call({ kind: 'marker', operation: 'update', id: 'point', label: 'Off' })
    expect(timeline().markers).toEqual([marker, { id: 'point', label: 'Off', timeMs: 10.5 }])
    await expect(call({ kind: 'marker', operation: 'update', id: 'point', timeMs: 501 })).rejects.toThrow(/within/)
    const result = await runSafeScript("scene.timeline('t').editItem({kind:'event',operation:'remove',id:'bang'})", app.host.editor.getScene())
    expect(result.scene.timelines[0].events).toEqual([])
    await call({ kind: 'marker', operation: 'remove', id: 'point' })
    expect(timeline().markers).toEqual([marker])
    await app.call('undo')
    expect(timeline().markers).toHaveLength(2)
  } finally { await app.close() }
})
