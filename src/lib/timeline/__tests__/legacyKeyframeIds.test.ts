import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { createLegacyKeyframeNormalizer } from '../legacyKeyframeIds'

/** Cross the JSON boundary so invalid historical IDs never require a cast to Keyframe. */
function loadScene(id: unknown) {
  const key = { id, timeMs: 0, value: 0, easing: { type: 'hold' } }
  const end = { id: 'end', timeMs: 350.125, value: -4, easing: { type: 'linear' } }
  return parseSceneJson(JSON.stringify({
    ...emptyScene(), layers: [{ ...newRectLayer(), id: 'tile' }],
    timelines: [{ id: 'main', durationMs: 1000, autoplay: false, loop: false, tracks: [
      { target: 'layers.tile.transform.x', keyframes: [key, end] },
      { target: 'layers.tile.transform.y', keyframes: [{ ...end, id: 'untouched' }] },
    ] }],
  }), true)
}

describe('legacy timeline identities at the JSON boundary', () => {
  it.each([
    ['absent', undefined], ['null', null], ['blank', ' \t '], ['numeric', 42], ['empty', ''],
  ] as const)('repairs a %s ID without rewriting authored fields or sibling tracks', (_, id) => {
    const original = loadScene(id)
    const before = structuredClone(original)
    const result = createLegacyKeyframeNormalizer()(original)
    const [track, sibling] = result.timelines[0].tracks
    const [key, end] = track.keyframes
    expect(key.id).toMatch(/\S/)
    expect(key.id).not.toBe('end')
    expect(key).toEqual({ ...before.timelines[0].tracks[0].keyframes[0], id: key.id })
    expect(end).toBe(original.timelines[0].tracks[0].keyframes[1])
    expect(sibling).toBe(original.timelines[0].tracks[1])
    expect(original).toEqual(before)
  })

  it('keeps a valid imported string ID verbatim, including surrounding whitespace', () => {
    const scene = loadScene(' preserved ')
    expect(createLegacyKeyframeNormalizer()(scene)).toBe(scene)
    expect(scene.timelines[0].tracks[0].keyframes[0].id).toBe(' preserved ')
  })

  it('matches the target across reordered tracks in restored history', () => {
    const normalize = createLegacyKeyframeNormalizer()
    const input = loadScene(undefined)
    const [x, y] = input.timelines[0].tracks
    y.keyframes = [structuredClone(x.keyframes[0])]
    const past = structuredClone(input)
    past.timelines[0].tracks.reverse()
    const ids = normalize(input).timelines[0].tracks.map(track => track.keyframes[0].id)
    expect(new Set(ids).size).toBe(2)
    expect(normalize(past).timelines[0].tracks.map(track => track.keyframes[0].id)).toEqual([ids[1], ids[0]])
  })

  it('distinguishes sub-millisecond positions on the same track', () => {
    const scene = loadScene(undefined)
    const keys = scene.timelines[0].tracks[0].keyframes
    keys.splice(1, 0, { ...keys[0], timeMs: 0.001 })
    const result = createLegacyKeyframeNormalizer()(scene).timelines[0].tracks[0].keyframes
    expect(result.map(key => key.timeMs)).toEqual([0, 0.001, 350.125])
    expect(new Set(result.map(key => key.id)).size).toBe(3)
  })

  it('reserves an authored ID even when it collides with a previous automatic assignment', () => {
    const normalize = createLegacyKeyframeNormalizer()
    const previous = normalize(loadScene(undefined)).timelines[0].tracks[0].keyframes[0].id
    const next = loadScene(undefined)
    next.timelines[0].tracks[1].keyframes[0].id = previous
    const [x, y] = normalize(next).timelines[0].tracks
    expect(y.keyframes[0].id).toBe(previous)
    expect(x.keyframes[0].id).toMatch(/\S/)
    expect(x.keyframes[0].id).not.toBe(previous)
    expect(normalize(next).timelines[0].tracks[0].keyframes[0].id).toBe(x.keyframes[0].id)
  })
})
