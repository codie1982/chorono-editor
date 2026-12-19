import { readFileSync } from 'node:fs'
import { parse } from 'opentype.js'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { newCircleLayer, newTextLayer, newPathStrokeLayer, emptyScene, newTimeline } from '@/lib/defaults'
import { makeAssignMotionPathCmd } from '@/lib/editor/commands-motion-path'
import { acquireSceneText } from '@/lib/export/text'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { textOutlineGeometry } from '@/lib/text/textOutlineGeometry'
import { makeTextOutlineCommand } from '@/lib/text/textOutlineCommand'
import type { Layer, ChronoScene } from '@/lib/types'
import { QuickAppearancePanel } from '../canvas/controls/QuickAppearancePanel'
import { PathStrokeSection } from '../PropertiesPanel'
import ScrubInput from '../inputs/ScrubInput'

/** Use both real panels on a legacy layer whose shape paint differs from
 * the rendered stroke. The saved contour includes a point inserted halfway. */
function editLegacyPath() {
  let guide = newPathStrokeLayer(), tree!: ReactTestRenderer
  guide.style = { stroke: { color: '#D23232', width: 15 } }
  guide.pathStroke!.path = { shapeType: 'custom', customPath: 'M20 0 L220 0' }
  guide.pathStroke!.stroke = { width: 18, color: '#000000', cap: 'round', glow: { color: '#FFAA00', blur: 3 } }
  guide.pathStroke!.trim = { mode: 'movingSegment', offset: .4, segmentLength: .2 }
  const show = () => <>
    <QuickAppearancePanel assets={[]} layer={guide} selectedStop={null} onSelectStop={vi.fn()} onChange={update} />
    <PathStrokeSection data={guide.pathStroke!} onChange={pathStroke => update({ ...guide, pathStroke })} />
  </>
  function update(layer: Layer) { guide = layer; tree.update(show()) }
  act(() => { tree = create(show()) })
  try {
    const widths = () => tree.root.findAllByType(ScrubInput).filter(item => item.props.propertyPath === 'pathStroke.stroke.width')
    expect(widths().map(row => row.props.value)).toEqual([18, 18])
    act(() => widths()[0].props.onChange(25))
    expect(widths()[1].props.value).toBe(25)
    act(() => widths()[1].props.onChange(16))
    expect(widths()[0].props.value).toBe(16)
    const input = () => tree.root.findByType('textarea')
    const type = (value: string) => act(() => input().props.onChange({ currentTarget: { value } }))
    type('M20 0 L')
    act(() => input().props.onBlur())
    expect(input().props['aria-invalid']).toBe(true)
    expect(guide.pathStroke!.path.customPath).toBe('M20 0 L220 0')
    type('M20 0 L120 0 L220 0')
    act(() => input().props.onBlur())
    expect(guide.pathStroke!.path.customPath).toBe('M20 0 L120 0 L220 0')
  } finally { act(() => tree.unmount()) }
  return guide
}

/** Sample two independent followers in composition pixels across the actual
 * editor JSON export/import boundary and an in-place glyph conversion. */
it('E3 keeps two pivots on the untrimmed path across paint, conversion, undo, redo and reopen', async () => {
  const guide = editLegacyPath(), ball = newCircleLayer(), text = newTextLayer()
  text.text = { value: 'O', fontSize: 24, color: '#FFAA00' }
  const initial: ChronoScene = { ...emptyScene(), layers: [guide, ball, text], timelines: [newTimeline()] }
  const original = structuredClone(guide)
  let linked = initial
  for (const layer of [ball, text]) {
    const cmd = makeAssignMotionPathCmd(linked, layer.id, guide.id, { seedIfEmpty: true,
      orientToNormal: true, offsetX: -12, offsetY: 20 })
    linked = cmd.execute(linked)
  }
  const font = parse(new Uint8Array(readFileSync('public/fonts/GeistVF.woff')).buffer, { lowMemory: true })
  const outline = textOutlineGeometry(font, text.text, () => ({ width: 18, actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: 16, actualBoundingBoxAscent: -3, actualBoundingBoxDescent: 19 }))!
  const convert = makeTextOutlineCommand(linked, linked.layers[2], outline)
  const converted = convert.execute(linked)
  expect(convert.undo(converted)).toEqual(linked)
  const output = await acquireSceneText(convert.execute(linked), 'editor-json', {}, {})
  try {
    const saved = parseSceneJson(output.value.text, true)
    expect(saved.layers[0]).toMatchObject(original)
    expect(saved.layers.map(layer => layer.id)).toEqual(initial.layers.map(layer => layer.id))
    expect(saved.layers[2].type).toBe('spline')
    for (const scene of [linked, converted, saved]) for (const layer of scene.layers.slice(1)) {
      for (const time of [0, 500, 1000]) {
        const world = resolveLayerWorldMatrix(layer, scene, time)
        const pivot = world.applyToPoint({ x: layer.transform.anchorX, y: layer.transform.anchorY })
        expect(pivot.x).toBeCloseTo(88 + time / 5)
        expect(pivot.y).toBeCloseTo(100)
        const direction = world.applyToVector({ x: 1, y: 0 })
        expect(Math.atan2(direction.y, direction.x)).toBeCloseTo(-Math.PI / 2)
      }
    }
  } finally { output.release() }
})
