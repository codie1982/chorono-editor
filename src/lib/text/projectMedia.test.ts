import { describe, expect, it } from 'vitest'
import { emptyScene, newImageLayer, newVideoLayer, newAudioLayer, newTextLayer } from '../defaults'
import { makeUpdateLayerCmd } from '../editor/commands-layer'
import { initHistory, pushHistory } from '../editor/history'
import { makeSessionProject, readSessionProject } from '../editor/session/SessionProject'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'

for (const direction of ['horizontal', 'vertical'] as const) {
  it.each(['', 'I', 'İstanbul', 'A\nB', '\n', 'A\n', 'e\u0301', '🌙', '字形', '  two spaces  '])(
    direction + ' text layout round trip for %j', value => {
      const layer = newTextLayer()
      const scene = { ...emptyScene(), layers: [layer] }
      const text = { ...layer.text!, value, direction, fontSize: 20, lineHeight: 1.5, letterSpacing: 1 }
      const cmd = makeUpdateLayerCmd(layer.id, { text }, layer)
      const edited = cmd.execute(scene)
      const reopened = parseSceneJson(JSON.stringify(edited), true).layers[0]
      expect(reopened.text?.value).toBe(value)
      const size = reopened.size!
      expect(size.width).toBeGreaterThan(0)
      expect(size.height).toBeGreaterThan(0)
      expect(direction === 'vertical' ? size.width : size.height).toBe(value.split('\n').length * 30)
      expect(cmd.undo(edited)).toEqual(scene)
    })
}

const dimensions = [[1,1],[1,4096],[1920,1080],[1080,1920],[3,5],[320,240],[640,360],[4096,1],[2048,2048],[127,128]]
for (const type of ['image', 'video'] as const) describe(type + ' source dimensions', () => {
  it.each(dimensions)('keeps %i × %i anchors centered after save', (width, height) => {
    const layer = type === 'image' ? newImageLayer('a', width, height) : newVideoLayer('a', width, height, 750)
    const scene = { ...emptyScene(), layers: [layer], assets: [{ id: 'a', type, name: 'a', url: 'data:,fixture' }] }
    const result = parseSceneJson(JSON.stringify(scene), true).layers[0]
    expect(result.size).toEqual({ width, height })
    expect(result.transform).toMatchObject({ anchorX: width/2, anchorY: height/2 })
    expect(result[type]?.assetId).toBe('a')
    if (type === 'video') expect(result.endMs).toBe(750)
  })
})
for (const type of ['audio','video'] as const) describe(type + ' retained media', () => {
  it.each(Object.entries({ silent: { volume: 0 }, muted: { muted: true }, trim: { startOffsetMs: 12.5 },
    loop: { loop: true }, gain: { volume: 0.75 }, delay: { startOffsetMs: 100 }, fraction: { volume: 0.125 },
    'trim and loop': { loop: true, startOffsetMs: 500 }, 'muted gain': { volume: 0.5, muted: true },
    'muted loop': { muted: true, loop: true } }))('keeps %s settings in the previous snapshot', (_, change) => {
    const layer = type === 'audio' ? newAudioLayer('media', 1000) : newVideoLayer('media', 20, 30, 1000)
    const value = { ...layer[type], ...change }
    const scene = { ...emptyScene(), layers: [{ ...layer, [type]: value }] }
    const file = makeSessionProject(pushHistory(initHistory(scene), emptyScene()), 'media')
    const { history } = readSessionProject(parseSceneJson(JSON.stringify(file), true))
    expect(history.present.layers).toHaveLength(0)
    expect(history.past[0].layers[0][type]).toEqual(value)
    expect(history.past[0].layers[0].endMs).toBe(1000)
  })
})
