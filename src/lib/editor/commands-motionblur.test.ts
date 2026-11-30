import { expect, it } from 'vitest'
import { DEFAULT_MOTION_BLUR, emptyScene, newRectLayer, newTimeline } from '../defaults'
import { evaluateTrack } from '../evaluator'
import { makeBakeMotionBlurCmd, makeUnbakeMotionBlurCmd, motionBlurBakeReason } from './commands-motionblur'

it('bakes delayed editable trails beneath a keyed source and restores source on Undo', () => {
  const scene = emptyScene(), layer = newRectLayer(), timeline = newTimeline()
  layer.motionBlur = { ...DEFAULT_MOTION_BLUR, enabled: true, frameInterval: 25, trailCount: 3 }
  scene.layers = [layer]
  timeline.layerIds = [layer.id]
  scene.timelines = [timeline]
  expect(motionBlurBakeReason(scene, layer)).toMatch(/Position keys/)
  timeline.tracks = [{ target: `layers.${layer.id}.transform.x`, keyframes: [
    { id: 'start', timeMs: 0, value: 10, easing: { type: 'linear' } },
    { id: 'end', timeMs: 100, value: 110, easing: { type: 'linear' } },
  ] }, { target: `layers.${layer.id}.opacity`, keyframes: [
    { id: 'opacity-start', timeMs: 0, value: layer.opacity, easing: { type: 'linear' } },
    { id: 'opacity-end', timeMs: 100, value: layer.opacity, easing: { type: 'linear' } },
  ] }]
  const command = makeBakeMotionBlurCmd(scene, layer.id)!
  const baked = command.execute(scene)
  const trail = baked.layers.find(item => item.name === 'Trail 1')!
  const keyTrack = baked.timelines[0].tracks.find(track => track.target === `layers.${trail.id}.transform.x`)!
  expect(evaluateTrack(keyTrack, 50)).toBe(35)
  expect(baked.timelines[0].layerIds).toContain(trail.id)
  expect(baked.layers.at(-1)?.id).toBe(layer.id)
  expect(command.undo(baked)).toBe(scene)
  const cleared = makeUnbakeMotionBlurCmd(baked, layer.id)!.execute(baked)
  expect(cleared.layers).toHaveLength(1)
  expect(cleared.timelines[0].layerIds).toEqual([layer.id])
  expect(cleared.timelines[0].tracks).toEqual(timeline.tracks)
})
