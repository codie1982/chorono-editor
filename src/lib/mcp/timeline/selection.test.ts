import { it, expect } from 'vitest'
import { newRectLayer, newTimeline, emptyScene } from '../../defaults'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { runSafeScript } from '../sandbox'

const target = 'layers.card.transform.x'
const keys = ['a','b'].map(keyId => ({ target, keyId }))
const track = { target, keyframes: [100,250,400].map((timeMs,i) => ({
  id: 'abc'[i], easing: { type: 'linear' as const }, timeMs, value: 10 * (i + 1), tangentMode: 'aligned' as const,
})) }
const source = { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'card' }],
  timelines: [{ ...newTimeline(), id: 't', durationMs: 1000, tracks: [track] }] }
source.composition.frameRate = 24

it.each([
  [{ operation: 'scale', pivotMs: 100, factor: 1.5 }, [100,325,400], [10,20,30]],
  [{ operation: 'stagger', direction: 'backward', offsetMs: 10 }, [100,240,400], [10,20,30]],
  [{ operation: 'alignToFrame' }, [1000 / 12,250,400], [10,20,30]],
  [{ operation: 'mirrorTiming' }, [100,250,400], [20,10,30]],
  [{ operation: 'reverseValues' }, [100,250,400], [20,10,30]],
  [{ operation: 'flatten' }, [100,250,400], [10,10,30]],
] as const)('applies %o with identical MCP and QuickJS keys and one Undo', async (fields, times, values) => {
  const app = fakeEditor()
  const edit = { ...fields, keys }
  try {
    app.replaceDocument(source)
    await app.call('edit_timeline_keys', { timelineId: 't', edit })
    const result = app.host.editor.getScene().timelines[0].tracks[0].keyframes
    expect(result.map(k => k.timeMs)).toEqual(times)
    expect(result.map(k => k.value)).toEqual(values)
    expect(result[2]).toEqual(track.keyframes[2])
    const other = await runSafeScript("scene.timeline('t').editKeys(" + JSON.stringify(edit) + ")", source)
    expect(other.scene.timelines[0].tracks[0].keyframes).toEqual(result)
    await app.call('undo')
    expect(app.host.editor.getScene()).toEqual(source)
  } finally { await app.close() }
})

it('rejects stale, nonadjacent or colliding selections atomically and honors explicit overwrite', async () => {
  const app = fakeEditor()
  const change = (edit: object) => app.call('edit_timeline_keys', { timelineId: 't', edit })
  const scale = { operation: 'scale', pivotMs: 100, factor: 2, keys }
  try {
    app.replaceDocument(source)
    await expect(change(scale)).rejects.toThrow(/already exists/)
    await expect(change({ ...scale, keys: [keys[0], keys[0]] })).rejects.toThrow(/ambiguous/)
    await expect(change({ operation: 'flatten', keys: [keys[0], { target, keyId: 'c' }] })).rejects.toThrow(/consecutive/)
    expect(app.historyLength()).toBe(0)
    await change({ ...scale, collisionPolicy: 'overwrite' })
    expect(app.host.editor.getScene().timelines[0].tracks[0].keyframes.map(k => k.id)).toEqual(['a','b'])
  } finally { await app.close() }
})
