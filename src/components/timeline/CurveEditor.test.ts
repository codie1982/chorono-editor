import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import CurveEditor from './CurveEditor'
import type { Track } from '@/lib/types'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { contentTimelineContext } from '@/lib/timeline/authoring/TimelineAuthoringContext'

function render(selected: string[], extraTracks: Track[] = []) {
  const scene = emptyScene()
  const layer = { ...newRectLayer(), id: 'probe' }
  scene.layers = [layer]
  scene.timelines = [{ id: 'curve', durationMs: 1000, autoplay: false, loop: false,
    tracks: [{ target: 'layers.probe.opacity', keyframes: [
      { id: 'start', timeMs: 0, value: 0, easing: { type: 'linear' } },
      { id: 'middle', timeMs: 500, value: 0.5, easing: { type: 'linear' } },
      { id: 'end', timeMs: 1000, value: 1, easing: { type: 'linear' } },
    ] }, ...extraTracks] }]
  return renderToStaticMarkup(createElement(CurveEditor, {
    scene, editor: {} as EditorStateReturn, selectedLayerId: layer.id,
    selectedTimelineId: 'curve', currentTimeMs: 500,
    onTimeChange() {}, selectedKfIds: new Set(selected), onSelectKeyframes() {},
  }))
}

function actions(html: string) {
  const toolbar = html.match(/<div role="toolbar" aria-label="Keyframe actions"[^>]*>[\s\S]*?<\/div>/)?.[0]
  expect(toolbar).toBeDefined()
  return toolbar!
}

describe('Curve Editor selection layout', () => {
  it('renders a legacy key without an id when the drag preview and hover are empty', () => {
    const track: Track = JSON.parse('{"target":"layers.probe.transform.x","keyframes":[{"timeMs":250,"value":42,"easing":{"type":"linear"}}]}')
    const html = render([], [track])
    expect(html).toContain('data-curve-key-target="layers.probe.transform.x"')
    expect(html).not.toContain('NaN')
    expect(track.keyframes[0]).not.toHaveProperty('id')
  })

  it('reserves identical fixed-height actions before the first key selection', () => {
    const empty = actions(render([]))
    const selected = actions(render(['middle']))
    const multi = actions(render(['start', 'middle', 'end']))
    // A conditional/wrapping row changes SVG origin/height on pointerdown,
    // turning a horizontal normalized drag into an unintended value edit.
    for (const toolbar of [empty, selected, multi]) {
      expect(toolbar).toContain('h-7 shrink-0')
      expect(toolbar).toContain('whitespace-nowrap overflow-x-auto')
      expect(toolbar).not.toContain('flex-wrap')
      expect(toolbar.match(/<button\b/g)).toHaveLength(11)
    }
    const classes = (toolbar: string) => toolbar.match(/class="([^"]*)"/)?.[1]
    expect(classes(empty)).toBe(classes(selected))
    expect(classes(empty)).toBe(classes(multi))
  })

  it('disables all actions without selection and enables Auto with selected keys', () => {
    const emptyButtons = actions(render([])).match(/<button\b[^>]*>/g)!
    expect(emptyButtons.every(button => /\bdisabled=""/.test(button))).toBe(true)
    const selectedButtons = actions(render(['middle'])).match(/<button\b[^>]*>/g)!
    expect(selectedButtons.filter(button => /\bdisabled=""/.test(button))).toHaveLength(0)
    expect(selectedButtons.some(button => button.includes('Preview automatic tangents'))).toBe(true)
  })

  it('keeps packed color, vector and discrete tracks out of the scalar value graph', () => {
    const extraTracks: Track[] = [
      { target: 'layers.probe.style.fill.color', keyframes: [
        { id: 'red', timeMs: 0, value: 0xff0000, easing: { type: 'linear' } },
        { id: 'blue', timeMs: 1000, value: 0x0000ff, easing: { type: 'linear' } },
      ] },
      { target: 'layers.probe.custom.vector', keyframes: [{ id: 'vec', timeMs: 0, value: { x: 0, y: 1 }, easing: { type: 'linear' } }] },
      { target: 'layers.probe.text.value', keyframes: [{ id: 'text', timeMs: 0, value: 'Title', easing: { type: 'linear' } }] },
    ]
    const html = render([], extraTracks)
    expect(html).toContain('>opacity</span>')
    expect(html).not.toContain('style.fill.color')
    expect(html).not.toContain('custom.vector')
    expect(html).not.toContain('text.value')
  })
})


describe('Curve Editor shared branch selection', () => {
  it('projects only exact model content keys in a private host, preserving the main scene default', () => {
    const scene = emptyScene(), model = newModelLayer('model')
    scene.layers = [model]
    scene.timelines = [{ id: 'content', durationMs: 1000, autoplay: false, loop: false, tracks: ['model3d.camera.yaw', 'transform.x'].map((path, i) => ({
      target: `layers.model.${path}`, keyframes: [{ id: `key-${i}`, timeMs: 0, value: 20, easing: { type: 'linear' } }],
    })) }]
    const props = { scene, editor: {} as EditorStateReturn, selectedLayerId: model.id, selectedTimelineId: 'content', currentTimeMs: 0,
      onTimeChange() {}, selectedKfIds: new Set<string>(), onSelectKeyframes() {} }
    const main = renderToStaticMarkup(createElement(CurveEditor, props))
    const detail = renderToStaticMarkup(createElement(CurveEditor, { ...props, context: contentTimelineContext(scene, model.id, 'content') }))
    expect(main).toContain('data-curve-key-id="key-1"'); expect(main).not.toContain('data-curve-key-id="key-0"')
    expect(detail).toContain('data-curve-key-id="key-0"'); expect(detail).not.toContain('data-curve-key-id="key-1"')
    expect(detail).not.toContain('aria-label="Bake ')
  })
  it('includes numeric keys from both selected branches while excluding an ancestor own keys and unrelated source', () => {
    const scene = emptyScene()
    scene.layers = ['parent', 'a', 'b', 'other'].map(id => ({ ...newRectLayer(), id, name: id, ...(id === 'a' ? { parentId: 'parent' } : {}) }))
    scene.timelines = [{ id: 'union', durationMs: 1000, autoplay: false, loop: false, tracks: scene.layers.map(layer => ({
      target: `layers.${layer.id}.transform.x`, keyframes: [{ id: `${layer.id}-key`, timeMs: 0, value: 10, easing: { type: 'linear' } }],
    })) }]
    const html = renderToStaticMarkup(createElement(CurveEditor, { scene, editor: {} as EditorStateReturn,
      selectedLayerId: 'a', selectedLayerIds: new Set(['a', 'b']), selectedTimelineId: 'union', currentTimeMs: 0,
      onTimeChange() {}, selectedKfIds: new Set<string>(), onSelectKeyframes() {} }))
    expect(html).toContain('a · transform.x'); expect(html).toContain('b · transform.x')
    expect(html).not.toContain('parent · transform.x'); expect(html).not.toContain('other · transform.x')
    expect(html).toContain('data-curve-key-id="a-key"'); expect(html).toContain('data-curve-key-id="b-key"')
  })
})
