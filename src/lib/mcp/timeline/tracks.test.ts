import { expect, it } from 'vitest'
import { newAudioLayer, newRectLayer, newTimeline } from '../../defaults'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { getCapabilities } from '../catalog'

it('discovers and edits Timeline tracks directly, preserving curve identity and rejecting live audio owners', async () => {
  const page = await getCapabilities('standard', { domain: 'motion2d', category: 'timeline' })
  if (!('items' in page)) throw new Error('Expected timeline results.')
  for (const name of ['clone_timeline','delete_timeline','update_track','remove_track','add_modifier','bake_track'])
    expect(page.items).toContainEqual(expect.objectContaining({ name, route: 'direct', callableInBatch: true }))
  const app = fakeEditor()
  const scene = app.host.editor.getScene
  const target = 'layers.box.transform.x'
  const track = { target, keyframes: [{ id: 'start', value: 20, timeMs: 0, easing: 'easeIn' as const },
    { id: 'end', value: 100, timeMs: 1000 }] }
  const audio = newAudioLayer('sound', 1000)
  audio.audio!.timelineId = 'intro'
  Object.assign(scene(), { layers: [{ ...newRectLayer(), id: 'box' }, audio],
    assets: [{ id: 'sound', name: 'Music', type: 'audio', url: 'blob:audio' }],
    timelines: [{ ...newTimeline(), id: 'intro', durationMs: 1000, tracks: [track] }] })
  const args = { timelineId: 'copy', target }
  const copy = () => scene().timelines[1].tracks[0]
  try {
    await expect(app.call('delete_timeline', { timelineId: 'intro' })).rejects.toThrow(/audio clip/)
    await app.call('clone_timeline', { timelineId: 'intro', newId: 'copy' })
    expect(copy().keyframes[0].id).not.toBe('start')
    const keys = structuredClone(copy().keyframes)
    await app.call('update_track', { ...args, patch: { enabled: true } })
    expect(copy().keyframes).toEqual(keys)
    await app.call('add_modifier', { ...args, modifier: { type: 'noise', weight: 0.1 } })
    expect(copy().modifiers).toHaveLength(1)
    await app.call('bake_track', { ...args, fps: 12, tolerance: 0 })
    expect(copy().modifiers ?? []).toHaveLength(0)
    await app.call('remove_track', args)
    expect(scene().timelines[1].tracks).toEqual([])
    await app.call('undo')
    expect(copy().keyframes.length).toBeGreaterThan(1)
    await app.call('delete_timeline', { timelineId: 'copy' })
    expect(scene().timelines[0].tracks[0]).toEqual(track)
  } finally { await app.close() }
})
