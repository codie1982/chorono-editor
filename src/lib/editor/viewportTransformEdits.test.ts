import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '../defaults'
import { sourceTransformChange } from '../canvas/math/sourceTransformChange'
import { makeBatchCmd } from './commands-batch'
import { buildViewportTransformCommands } from './viewportTransformEdits'
import { captureViewportRecording } from './viewportRecording'

/** The displayed pose is intentionally different from the authored base. */
function fixture() {
  const layer = newRectLayer()
  const timeline = newTimeline()
  layer.id = 'card'
  layer.transform.x = 20
  layer.transform.y = 50
  timeline.id = 'active'
  timeline.durationMs = 1000
  timeline.loop = true
  timeline.layerIds = []
  timeline.tracks = [
    { target: 'layers.card.transform.x', keyframes: [
      { id: 'x0', timeMs: 0, value: 40, easing: { type: 'hold' } },
      { id: 'x4', timeMs: 400, value: 80, easing: { type: 'easeOut' } },
    ] },
    { target: 'layers.card.transform.y', keyframes: [
      { id: 'y0', timeMs: 0, value: 70, easing: { type: 'linear' } },
      { id: 'y6', timeMs: 600, value: 80, easing: { type: 'linear' } },
    ] },
  ]
  const scene = { ...emptyScene(), layers: [layer], timelines: [timeline] }
  scene.composition.frameRate = 10
  const displayedStart = { ...layer.transform, x: 60, y: 75 }
  const move = (x: number, y: number) => {
    const change = sourceTransformChange({ originalLayer: layer, transform: displayedStart }, { ...displayedStart, x, y })
    return change ? [change] : []
  }
  return { scene, layer, timeline, move }
}

const options = { timelineId: 'active', timeMs: 300, timeBasis: 'local' as const, autoKeyframe: false, manualPositionOffset: true }

describe('viewport Manual and recording', () => {
    it('offsets the base and every position key using the displayed local delta', () => {
      const { scene, timeline, move } = fixture()
      const command = makeBatchCmd('Move', buildViewportTransformCommands(scene, move(73, 70), options))
      const result = command.execute(scene)
      expect(result.layers[0].transform).toMatchObject({ x: 33, y: 45 })
      const deltas = [13, -5]
      deltas.forEach((delta, index) => {
        const original = timeline.tracks[index].keyframes
        expect(result.timelines[0].tracks[index].keyframes).toEqual(original.map(key => ({ ...key, value: Number(key.value) + delta })))
      })
      expect(command.undo(result)).toEqual(scene)
      expect(command.execute(command.undo(result))).toEqual(result)
    })

    it('coalesces repeated samples into local frames and preserves a returning gesture as a single undo', () => {
      const { scene, move } = fixture()
      let global = 1380
      const recorder = captureViewportRecording(scene, { timelineId: 'active', timeBasis: 'globalPlayback', getTimeMs: () => global })!
      recorder.sample(move(90, 75)); global += 11; recorder.sample(move(95, 75))
      global = 1408; recorder.sample(move(115, 75))
      global = 1511; recorder.sample(move(60, 75))
      const command = makeBatchCmd('Record', buildViewportTransformCommands(scene, [], { ...options, autoKeyframe: true }, recorder.read()))
      const result = command.execute(scene)
      expect(result.timelines[0].tracks[0].keyframes.map(key => [key.timeMs, key.value])).toEqual([[0, 40], [300, 95], [400, 115], [500, 60]])
      expect(result.timelines[0].tracks[0].keyframes[2]).toMatchObject({ id: 'x4', easing: { type: 'easeOut' } })
      expect(result.timelines[0].tracks[1]).toBe(scene.timelines[0].tracks[1])
      expect(result.timelines[0].layerIds).toEqual(['card'])
      expect(command.undo(result)).toEqual(scene)
    })
  })
