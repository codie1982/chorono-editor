import { readFileSync } from 'node:fs'
import { parse } from 'opentype.js'
import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newRectLayer, newTextLayer, newTimeline } from '../defaults'
import { executeAuthoredCommand } from '../editor/authoring/AuthoringCommand'
import { resolveLayerWorldMatrix } from '../geometry/resolveLayerWorldMatrix'
import { computeSplineBounds } from '../spline/geometry/computeSplineBounds'
import type { TextStyle } from '../types/text'
import { assertTextOutlineSource, makeTextOutlineCommand } from './textOutlineCommand'
import { textOutlineGeometry } from './textOutlineGeometry'
import { prepareTextOutline } from './prepareTextOutline'
import { layoutTextRuns } from './layoutTextRuns'

const font = parse(new Uint8Array(readFileSync('public/fonts/GeistVF.woff')).buffer, { lowMemory: true })
const style: TextStyle = { value: 'O', color: '#8012dd', fontSize: 24 }

/** Controlled top-baseline metrics. Ink starts 3px below the baseline and
 * has a 2px left bearing, 1px right inset and 16px height. */
function measure(text: string, align: 'left' | 'center') {
  const width = text.length * 18, anchor = align === 'left' ? 0 : width / 2
  return { width, actualBoundingBoxLeft: anchor - 2, actualBoundingBoxRight: width - 1 - anchor,
    actualBoundingBoxAscent: -3, actualBoundingBoxDescent: 19 }
}

function fixture() {
  const scene = emptyScene(), source = newTextLayer(), timeline = newTimeline()
  const parent = { ...newRectLayer(), type: 'group' as const }
  parent.transform.rotationDeg = 32
  source.parentId = parent.id
  source.text = { ...style, stroke: { width: 2, color: '#224433' } }
  source.transform = { ...source.transform, anchorX: 21, anchorY: 13, rotationDeg: -8, scaleX: -1.5, scaleY: 2 }
  source.opacity = .75
  source.paramBindings = { opacity: 'amount' }
  scene.layers = [parent, source, newRectLayer()]
  timeline.layerIds = [source.id]
  timeline.tracks = [{ target: `layers.${source.id}.transform.x`,
    keyframes: [{ id: 'move', value: 75, timeMs: 0, easing: { type: 'linear' } }] }]
  scene.timelines = [timeline]
  return { scene, source, timeline }
}

it('replaces the payload in place and preserves the world-space baseline, stacking, pivot, keys and parent in one Undo', () => {
  const { scene, source } = fixture(), previous = structuredClone(scene)
  const data = textOutlineGeometry(font, source.text!, measure)!
  const cmd = makeTextOutlineCommand(scene, source, data)
  const after = executeAuthoredCommand(cmd, scene), next = after.layers[1]
  expect(scene).toEqual(previous)
  expect(after.layers.map(layer => layer.id)).toEqual(scene.layers.map(layer => layer.id))
  expect(next).toMatchObject({ name: source.name, type: 'spline', opacity: source.opacity, parentId: source.parentId,
    transform: source.transform, paramBindings: source.paramBindings, style: {
      fill: { type: 'solid', color: style.color }, stroke: { color: '#224433', width: 2, alignment: 'outside' },
    } })
  expect(next.text).toBeUndefined()
  expect(next.size).toBeUndefined()
  expect(Object.keys(next.spline!.contours)).toHaveLength(2)
  expect(resolveLayerWorldMatrix(next, after, 0)).toEqual(resolveLayerWorldMatrix(source, scene, 0))
  expect(after.timelines).toBe(scene.timelines)
  expect(cmd.undo(cmd.execute(scene))).toEqual(previous)
  expect(() => cmd.execute({ ...scene, layers: [] })).toThrow(/scene changed/)
})

it('restores exact authored text and outline snapshots through editor Undo and Redo, rejecting stale initial application', () => {
  const { scene } = fixture()
  let editor!: EditorStateReturn, tree!: ReactTestRenderer
  function Host() { editor = useEditorState(scene); return null }
  act(() => { tree = create(createElement(Host)) })
  try {
    const before = editor.getScene(), source = before.layers[1]
    const cmd = makeTextOutlineCommand(before, source, textOutlineGeometry(font, source.text!, measure)!)
    act(() => editor.dispatchCommand(cmd))
    const converted = editor.getScene()
    expect(converted.layers[1].type).toBe('spline')
    expect(editor.canUndo).toBe(true)
    expect(() => cmd.execute(converted)).toThrow(/scene changed/)
    act(() => editor.undo())
    expect(editor.getScene()).toEqual(before)
    expect(editor.canUndo).toBe(false)
    expect(editor.canRedo).toBe(true)
    act(() => editor.redo())
    expect(editor.getScene()).toEqual(converted)
    expect(editor.canRedo).toBe(false)
    expect(editor.canUndo).toBe(true)
  } finally { act(() => tree.unmount()) }
})

it.each([['left', 2], ['center', -7], ['right', -16]] as const)(
  'fits real glyph outlines to the original %s-aligned ink rather than its logical text box', (textAlign, x) => {
    const data = textOutlineGeometry(font, { ...style, textAlign }, measure)!
    const bounds = computeSplineBounds(data)
    expect(bounds.x).toBeCloseTo(x)
    expect(bounds.y).toBeCloseTo(3)
    expect(bounds.width).toBeCloseTo(15)
    expect(bounds.height).toBeCloseTo(16)
  })

it('uses displayed uppercase, line spacing, blank rows and upright vertical placement', () => {
  const metrics = vi.fn(measure)
  const data = textOutlineGeometry(font, { ...style, value: 'ab\n\nc', uppercase: true, letterSpacing: 4,
    direction: 'vertical', lineHeight: 1.5 }, metrics)!
  expect(metrics.mock.calls).toEqual([['A', 'center'], ['B', 'center'], ['C', 'center']])
  const bounds = computeSplineBounds(data)
  expect(bounds.x).toBeCloseTo(5)
  expect(bounds.y).toBeCloseTo(3)
  expect(bounds.width).toBeCloseTo(87)
  expect(bounds.height).toBeCloseTo(44)
})

it('retains underline geometry, gradient and stretched texture fills', () => {
  const { scene, source } = fixture()
  const text: TextStyle = { ...style, value: 'TO', textAlign: 'right', underline: true, letterSpacing: 4,
    gradient: { type: 'linear', angle: 30, stops: [{ color: '#111111', offset: 0 }, { color: '#444444', offset: 1 }] } }
  const layout = layoutTextRuns(text.value, text, () => 18)
  expect(layout.runs.map(run => run.x)).toEqual([-40, -18])
  expect(layout.underlines[0]).toMatchObject({ x: -40, width: 40, height: 1.6 })
  const data = textOutlineGeometry(font, text, measure)!
  expect(Object.keys(data.subShapes)).toHaveLength(3)
  source.text = text
  const gradient = makeTextOutlineCommand(scene, source, data).execute(scene).layers[1].style?.fill
  expect(gradient).toMatchObject({ type: 'gradient', gradient: text.gradient })
  source.text = { ...text, textureAssetId: 'cloth' }
  const texture = makeTextOutlineCommand(scene, source, data).execute(scene).layers[1].style?.fill
  expect(texture).toMatchObject({ type: 'image', image: { assetId: 'cloth', fit: 'fill' } })
})

it('declines unsupported text readers or writers without discarding sources', () => {
  const { scene, source, timeline } = fixture()
  const check = () => assertTextOutlineSource(scene, source)
  timeline.tracks[0].target = `layers.${source.id}.text.fontSize`
  expect(check).toThrow(/animation/)
  timeline.tracks = []
  source.paramBindings = { 'text.value': 'title' }
  expect(check).toThrow(/live references/)
  delete source.paramBindings
  scene.parameterWires = [{ id: 'w', enabled: false, expression: 's', blendMode: 'override', createdAt: 0, updatedAt: 0,
    source: { layerId: source.id, propertyPath: 'text.fontSize', valueType: 'number' },
    target: { layerId: scene.layers[2].id, propertyPath: 'opacity', valueType: 'number' } }]
  expect(check).toThrow(/live references/)
  scene.parameterWires = []
  source.text!.shadow = { x: 5, y: 1, blur: 0, color: '#111111' }
  expect(check).toThrow(/shadow/)
  delete source.text!.shadow
  scene.layers[2].instanceOf = source.id
  expect(check).toThrow(/instances/)
})

it('never substitutes bundled outlines for an unavailable system face without consent', async () => {
  const { scene, source } = fixture(), before = structuredClone(scene)
  const consent = vi.fn(() => false)
  await expect(prepareTextOutline(scene, source, new AbortController().signal, consent)).resolves.toBeNull()
  expect(consent).toHaveBeenCalledWith('sans-serif')
  expect(scene).toEqual(before)
})

it('preserves the block input and measurement limits and fails cleanly on missing glyphs', () => {
  expect(() => textOutlineGeometry(font, { ...style, value: 'A'.repeat(4097) }, measure)).toThrow(/4096/)
  expect(() => textOutlineGeometry(font, { ...style, value: '\u{10ffff}' }, measure)).toThrow(/glyph/)
  expect(() => textOutlineGeometry(font, style, () => ({ ...measure('A', 'left'), actualBoundingBoxLeft: NaN }))).toThrow(/measure/)
  expect(textOutlineGeometry(font, { ...style, value: '   \n' }, measure)).toBeNull()
})
