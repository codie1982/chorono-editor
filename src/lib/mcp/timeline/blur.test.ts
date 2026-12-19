import { expect, it } from 'vitest'
import { DEFAULT_MOTION_BLUR, emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { runSafeScript } from '../sandbox'
import { makeUnbakeMotionBlurCmd } from '../../editor/commands-motionblur'
import { remapCloneLayerReferences } from '../../clone/CloneReferenceRemapper'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'

it('owns only generated trails after reopen and rejects changed, misplaced or foreign groups', async () => {
  const source = emptyScene()
  const layer = newRectLayer()
  layer.id = 'hero'
  layer.motionBlur = { ...DEFAULT_MOTION_BLUR, enabled: true, trailCount: 3, frameInterval: 25 }
  source.layers = [layer]
  source.timelines = [{ ...newTimeline(), id: 'shot', layerIds: [layer.id], tracks: [{
    target: 'layers.hero.transform.x', keyframes: [0,100].map(timeMs => ({
      id: 'key'+timeMs, timeMs, value: timeMs, easing: { type: 'linear' as const },
    })),
  }] }]
  const app = fakeEditor()
  const change = (operation: string) => app.call('edit_motion_blur_bake', { layerId: 'hero', operation })
  try {
    app.replaceDocument(source)
    await change('bake')
    const baked = app.host.editor.getScene()
    const group = baked.layers[0]
    expect(group.motionBlurBake?.sourceId).toBe('hero')
    expect(baked.timelines[0].tracks.slice(1).map(t => t.keyframes[0].timeMs).sort((a,b) => a-b)).toEqual([25,50,75])
    expect(remapCloneLayerReferences(group, { hero: 'copy' }).motionBlurBake?.sourceId).toBe('copy')
    const extra = { ...newRectLayer(), parentId: group.id }
    expect(makeUnbakeMotionBlurCmd({ ...baked, layers: [...baked.layers, extra] }, 'hero')).toBeNull()
    const foreign = { ...group, motionBlurBake: { ...group.motionBlurBake!, sourceId: 'other' } }
    expect(makeUnbakeMotionBlurCmd({ ...baked, layers: [foreign, ...baked.layers.slice(1)] }, 'hero')).toBeNull()
    const reopened = parseSceneJson(JSON.stringify(baked))
    const result = await runSafeScript("scene.editMotionBlurBake('hero','unbake')", reopened)
    expect(result.scene.layers.map(l => l.id)).toEqual(['hero'])
    await change('unbake')
    expect(app.host.editor.getScene().timelines[0].tracks).toEqual(source.timelines[0].tracks)
    await app.call('undo')
    expect(app.host.editor.getScene().layers[0].id).toBe(group.id)
  } finally { await app.close() }
})
