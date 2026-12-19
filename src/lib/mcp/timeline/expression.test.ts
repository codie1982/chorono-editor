import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { runSafeScript } from '../sandbox'

const request = { layerId: 'a', path: 'size.width', startMs: 0, endMs: 2000, fps: 60, tolerance: 0 }

/** Formula has known extrema at 500 and 1500ms. */
function source() {
  const scene = emptyScene()
  scene.composition.durationMs = 2000
  scene.layers = [{ ...newRectLayer(), id: 'a' }]
  scene.timelines = [{ id: 'motion', durationMs: 2000, loop: false, autoplay: true, tracks: [] }]
  scene.layers[0].propertyExpressions = { version: 1, fields: {
    'size.width': { resultType: 'number', formula: '100+20*sin(timeSec*pi)', timelineId: 'motion', sources: {} },
  } }
  return scene
}

it('holds a one-use document review, checking mutable live parameters, revision, range and sample budget', async () => {
  const app = fakeEditor(), scene = source(), params = new Map([['gain', 1]])
  app.host.getLiveFrame = () => ({ overrides: new Map(), paramValues: params })
  const preview = () => app.call('preview_expression_bake', request)
  const apply = (previewId: string) => app.call('apply_expression_bake', { previewId })
  try {
    app.replaceDocument(scene)
    await expect(app.call('preview_expression_bake', { ...request, startMs: 500, endMs: 200 })).rejects.toThrow()
    await expect(app.call('preview_expression_bake', { ...request, endMs: 400000 })).rejects.toThrow(/sample|limit|20000/i)
    const first = await preview()
    expect(first).toMatchObject({ resultType: 'number', parameterCount: 1, revision: 0 })
    params.set('gain', 2)
    await expect(apply(first.previewId)).rejects.toThrow(/changed/)
    await expect(apply(first.previewId)).rejects.toThrow(/Preview/)
    expect(app.historyLength()).toBe(0)
    const second = await preview()
    await app.call('update_timeline', { timelineId: 'motion', patch: { loop: true } })
    await expect(apply(second.previewId)).rejects.toThrow(/changed/)
    await app.call('undo')
    const third = await preview()
    app.replaceDocument(scene)
    await expect(apply(third.previewId)).rejects.toThrow(/Preview/)
    await apply((await preview()).previewId)
    const result = app.host.editor.getScene()
    expect(result.layers[0].propertyExpressions?.fields['size.width']).toBeUndefined()
    for (const time of [0, 250, 500, 1000, 1500, 2000]) {
      const at = (s: typeof scene) => evaluateSceneFrame(s, time).overrides.get('layers.a.size.width')
      expect(at(result)).toBeCloseTo(100 + 20 * Math.sin(time * Math.PI / 1000), 6)
      expect(at(result)).toBeCloseTo(at(scene) as number, 6)
    }
    await app.call('undo')
    expect(app.host.editor.getScene()).toEqual(scene)
  } finally { await app.close() }
})

it('shares reviewed expression conversion within one isolated script', async () => {
  const result = await runSafeScript('scene.applyExpressionBake(scene.previewExpressionBake(' + JSON.stringify(request) + ').previewId)', source())
  expect(result.scene.timelines[1].tracks[0].target).toBe('layers.a.size.width')
  expect(evaluateSceneFrame(result.scene, 1500).overrides.get('layers.a.size.width')).toBeCloseTo(80)
})
