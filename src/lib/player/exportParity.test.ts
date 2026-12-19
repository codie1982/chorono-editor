import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newEllipseLayer, newCircleLayer, newTextLayer, newLineLayer,
  newPolygonLayer, newStarLayer, newArrowLayer, newRingLayer, newArcLayer } from '../defaults'
import { defaultRuntimeExporter } from '../export/RuntimeExporter'
import { exportToRuntime } from '../export/runtimeExport'
import { prepareRenderFrame } from '../render/prepareRenderFrame'
import { decodeRuntimeScene } from './RuntimeSceneLoader'
import { ChronoPlayer } from './ChronoPlayer'
import type { EasingType } from '../types'

const channels = {
  'transform.x': [-100, 100], 'transform.y': [10, -10], 'transform.scaleX': [1, -1],
  'transform.scaleY': [2, 0.5], 'transform.rotationDeg': [90, 270], opacity: [1, 0],
  'transform.anchorX': [0, 80], 'transform.anchorY': [40, 0], 'size.width': [1, 400], 'size.height': [100, 20],
}
const curves: [EasingType, number][] = [['linear',0.25],['easeIn',1/64],['easeOut',37/64],['easeInOut',1/16],['hold',0]]
for (const [path, [start, end]] of Object.entries(channels)) describe(path + ' exported playback', () => {
  for (const [type, quarter] of curves) it('agrees at the boundaries and quarter frame for ' + type, () => {
    const target = 'layers.item.' + path
    const scene = { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'item' }],
      timelines: [{ id: 'tl', autoplay: true, loop: false, durationMs: 1000, tracks: [{ target, keyframes: [
        { id: 'a', timeMs: 0, value: start, easing: { type } },
        { id: 'b', timeMs: 1000, value: end, easing: { type: 'linear' as const } },
      ] }] }] }
    const source = structuredClone(scene)
    const player = new ChronoPlayer(decodeRuntimeScene(JSON.parse(JSON.stringify(defaultRuntimeExporter.export(scene)))))
    for (const [ms, expected] of [[0, start], [250, start + quarter * (end-start)], [1000, end]]) {
      expect(player.tick(ms).overrides.get(target)).toBeCloseTo(expected, 7)
      expect(prepareRenderFrame(scene, ms).overrides.get(target)).toBeCloseTo(expected, 7)
    }
    expect(scene).toEqual(source)
  })
})

const kinds = { rect: newRectLayer, ellipse: newEllipseLayer, circle: newCircleLayer, text: newTextLayer,
  line: newLineLayer, polygon: newPolygonLayer, star: newStarLayer, arrow: newArrowLayer, ring: newRingLayer, arc: newArcLayer }
for (const [name, build] of Object.entries(kinds)) {
  for (const [label, edit] of Object.entries({ transparent: { opacity: 0 }, partial: { opacity: 0.375 },
    'layer name': { name: 'Ay 🌙' }, 'nonzero start': { startMs: 125 } })) {
    it(name + ' exports ' + label + ' with stable geometry', () => {
      const layer = { ...build(), ...edit }
      const source = { ...emptyScene(), layers: [layer] }
      const scene = decodeRuntimeScene(JSON.parse(JSON.stringify(exportToRuntime(source))))
      expect(scene.layers[0]).toMatchObject({ ...edit, id: layer.id, type: layer.type, transform: layer.transform })
      expect(scene.layers[0].shape).toEqual(layer.shape)
    })
  }
}
it.each(Object.entries({
  future: { version: '9', runtime: emptyScene() }, unversioned: { runtime: emptyScene() }, missing: null,
  nested: { version: '1.0', runtime: { version: '1.0', runtime: emptyScene() } },
  incomplete: { version: '1.0', runtime: {} }, assets: { ...emptyScene(), assets: null },
  layers: { ...emptyScene(), layers: 17 }, composition: { ...emptyScene(), composition: [] },
  bindings: { ...emptyScene(), bindings: 'none' }, timing: { ...emptyScene(), timelines: {} },
}))('does not start a player on a damaged %s envelope', (_, data) => {
  expect(() => decodeRuntimeScene(data)).toThrow(/version|scene/i)
})
